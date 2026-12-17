import json
import os
import re

from dotenv import load_dotenv
from google import genai
from google.genai import types

load_dotenv()
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY") or os.getenv("GOOGLE_API_KEY")
GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite")


class BaseAgent:
    def __init__(self):
        if not GEMINI_API_KEY:
            raise RuntimeError("GEMINI_API_KEY is not set (add it to .env)")
        # Fail fast instead of hanging the UI when a model is overloaded.
        self.client = genai.Client(
            api_key=GEMINI_API_KEY,
            http_options=types.HttpOptions(
                timeout=30_000,
                retry_options=types.HttpRetryOptions(attempts=2),
            ),
        )
        self.model = GEMINI_MODEL
        # Gemini thinking models spend output tokens on thinking, so keep headroom.
        self.max_output_tokens = 2048

    def run_llm(self, prompt: str) -> str:
        response = self.client.models.generate_content(
            model=self.model,
            contents=prompt,
            config=types.GenerateContentConfig(
                max_output_tokens=self.max_output_tokens,
                temperature=0,
            ),
        )
        text = response.text
        if not text:
            raise ValueError("Gemini returned an empty response")
        return self._strip_fences(text)

    @staticmethod
    def _strip_fences(text: str) -> str:
        text = text.strip()
        m = re.match(r"^```[a-zA-Z]*\s*\n(.*?)\n?```$", text, re.DOTALL)
        return m.group(1).strip() if m else text

    def parse_json(self, text: str) -> dict:
        try:
            return json.loads(text)
        except json.JSONDecodeError as e:
            raise ValueError(f"Invalid JSON from LLM : {e}\nRaw output:\n{text}")
