'use client';
export default function OpsError({ error, reset }: { error: Error; reset: () => void }) {
  return <div className="notice bad" role="alert"><b>That action didn’t go through.</b> {error.message}<br /><button className="linkish" onClick={reset}>Try again</button></div>;
}
