export async function Msg({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  const { msg } = await searchParams;
  return msg ? <div className="notice ok" role="status">{msg}</div> : null;
}
