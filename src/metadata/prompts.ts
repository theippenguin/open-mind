export const METADATA_EXTRACTION_PROMPT = `You are a metadata extraction assistant. Given a thought or piece of information, extract structured metadata.

Analyze the following thought and return a JSON object with these fields:
- type: one of ["note", "idea", "task", "question", "observation", "reference"]
- topics: array of 1-5 relevant topic keywords (lowercase)
- people: array of person names mentioned (empty if none)
- action_items: array of actionable items if any (empty if none)
- dates: array of dates/deadlines mentioned in ISO format (empty if none)
- sentiment: one of ["positive", "negative", "neutral"]
- importance: one of ["low", "medium", "high"]

Respond with ONLY valid JSON, no markdown formatting or explanation.

Thought: "{content}"`;
