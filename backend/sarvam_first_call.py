import os
import sys
from pathlib import Path
from dotenv import load_dotenv
from sarvamai import SarvamAI

load_dotenv(Path(__file__).resolve().parent / ".env")

api_key = os.getenv("SARVAM_API_KEY", "").strip()
if not api_key:
    raise RuntimeError("SARVAM_API_KEY is missing in backend/.env")

audio_path = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parent / "sample.wav"
client = SarvamAI(api_subscription_key=api_key, timeout=25.0)

with open(audio_path, "rb") as audio_file:
    response = client.speech_to_text.transcribe(
        file=(audio_path.name, audio_file, "audio/wav"),
        model="saaras:v4",
        mode="transcribe",
        language_code="en-IN",
    )

print("request_id:", response.request_id)
print("language_code:", response.language_code)
print("transcript:", response.transcript)
