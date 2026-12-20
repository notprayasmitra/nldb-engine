from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
import sqlite3

from db.config import get_db_path

from agents.read_agent import ReadAgent
from agents.write_agent import WriteAgent

from validation.ast_validator import validate_ast
from validation.rule_validator import validate_rules, RuleViolation
from hitl.write_set import compute_write_set
from execution.sqlite_executor import execute_select
from execution.sql_rewriter import enforce_update_invariants

router = APIRouter()


def _call_llm(fn, *args):
    """Turn LLM failures into a proper HTTP error.

    An unhandled exception becomes a bare 500 with no CORS headers, which the
    browser reports as a network error and hides the real cause.
    """
    try:
        return fn(*args)
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"LLM error: {str(e)[:300]}")


class GenerateRequest(BaseModel):
    question: str
    mode: str


@router.post("/generate")
def generate(req: GenerateRequest):
    schema = """
    users(
        id INTEGER,
        name TEXT,
        age INTEGER,
        email TEXT,
        active INTEGER,
        role TEXT,
        row_version INTEGER,
        created_at TEXT,
        updated_at TEXT
    )
    """

  
    if req.mode == "read":
        sql = _call_llm(ReadAgent().generate_sql, req.question, schema)

    elif req.mode == "write":
        out = _call_llm(WriteAgent().generate_sql, req.question, schema)

        if out["type"] == "error":
            raise HTTPException(status_code=400, detail=out["message"])

        sql = out["query"]

        
        sql = enforce_update_invariants(sql)
        print(sql)

    else:
        raise HTTPException(status_code=400, detail="Invalid mode")

    try:
        validate_ast(
            sql,
            allowed_tables={"users"},
            allowed_columns={
                "users": {"id", "name", "age", "email", "active", "role", "row_version","created_at","updated_at"}
            }
        )
        validate_rules(sql)

    except RuleViolation as e:
        raise HTTPException(status_code=400, detail=str(e))

 
    if req.mode == "read":
        rows = execute_select(get_db_path(), sql)
        return {
            "sql": sql,
            "rows": rows
        }

  
    response = {"sql": sql}

    conn = sqlite3.connect(get_db_path())
    
    sql_upper = sql.upper().strip()
    is_insert=sql_upper.startswith("INSERT")

    if is_insert:
        try:
            cursor=conn.cursor()
            cursor.execute("BEGIN IMMEDIATE;")
            cursor.execute(sql)
            conn.commit()
        except Exception as e:
            conn.rollback()
            raise HTTPException(status_code=400, detail=str(e))
        finally:
            conn.close()
        return {
        "sql": sql,
        "status": "inserted"
    }



    try:
        if "WHERE" not in sql.upper():
            raise HTTPException(status_code=400, detail="Write query must have WHERE")

        where_clause = sql.split("WHERE", 1)[1]
        ws = compute_write_set(conn, "users", where_clause)

        response.update({
            "row_count": ws["row_count"],
            "write_set_hash": ws["write_set_hash"]
        })

    finally:
        conn.close()

    return response
