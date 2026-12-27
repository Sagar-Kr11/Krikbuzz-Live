const { LLM_API_KEY: key, LLM_MODEL: model, LLM_URL: url } = process.env;
if (
  !key ||
  url !== "https://api.groq.com/openai/v1/chat/completions" ||
  !model
) {
  console.error(
    "Check LLM_API_KEY, LLM_URL and LLM_MODEL in .env against .env.example.",
  );
  process.exit(1);
}
try {
  const res = await fetch(url, {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(15000),
    headers: {
      Authorization: "Bearer " + key,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      reasoning_effort: "low",
      max_completion_tokens: 256,
      messages: [{ role: "user", content: "Reply with the single digit 1." }],
    }),
  });
  if (!res.ok)
    throw new Error(
      {
        401: "Key rejected.",
        403: "Check project permissions.",
        429: "Rate limited. Check your Groq limits.",
        400: "Check the model and request settings.",
      }[res.status] || "Provider request failed.",
    );
  if ((await res.json()).choices?.[0]?.message?.content?.trim() !== "1")
    throw Error();
  console.log(
    "Groq responded successfully. Restart Krikbuzz to load changed settings.",
  );
} catch (e) {
  console.error(
    e.message ||
      "No valid model response. Check your connection and configuration.",
  );
  process.exitCode = 1;
}
