
import os
from dotenv import load_dotenv
from sarvamai import SarvamAI

# Load API key
load_dotenv()

api_key = os.getenv("SARVAM_API_KEY")

if not api_key:
    raise ValueError("Sarvam API key not found!")

# Initialize Sarvam
client = SarvamAI(
    api_subscription_key=api_key
)

print("Connecting to Sarvam AI...")

try:
    response = client.text.translate(
        input="வணக்கம்",
        source_language_code="ta-IN",
        target_language_code="en-IN"
    )

    print("API Response received!")
    print("Translation:", response.translated_text)
    print("Sarvam API connection successful!")

except Exception as error:
    print("API connection failed!")
    print("Error:", error)
