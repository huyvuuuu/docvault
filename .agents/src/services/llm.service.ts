const openAiKey = process.env.OPENAI_API_KEY ?? "";
const openAiModel = process.env.OPENAI_MODEL ?? "gpt-4.1-mini";

type LlmMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

export async function generateAnswer(messages: LlmMessage[]): Promise<string> {
  if (!openAiKey) {
    const userMessage = [...messages].reverse().find((message) => message.role === "user")?.content ?? "";
    return [
      "Stargate Agent pipeline is connected.",
      "",
      `I received: "${userMessage}"`,
      "",
      "Add OPENAI_API_KEY in the agent environment to enable real LLM reasoning.",
    ].join("\n");
  }

  const response = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${openAiKey}`,
    },
    body: JSON.stringify({
      model: openAiModel,
      input: messages.map((message) => ({
        role: message.role,
        content: message.content,
      })),
    }),
  });

  const payload = await response.json() as {
    output_text?: string;
    error?: { message?: string };
    output?: Array<{ content?: Array<{ text?: string }> }>;
  };

  if (!response.ok) {
    throw new Error(payload.error?.message ?? "LLM request failed.");
  }

  return payload.output_text
    ?? payload.output?.flatMap((item) => item.content ?? []).map((item) => item.text ?? "").join("\n").trim()
    ?? "The LLM did not return text.";
}
