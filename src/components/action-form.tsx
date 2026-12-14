"use client";

import { useActionState } from "react";

type State = { error?: string; ok?: string } | undefined;

/** A form wired to a server action that returns {error} or {ok}. */
export default function ActionForm({
  action,
  children,
  submit = "Save",
  className,
}: {
  action: (state: State, form: FormData) => Promise<State>;
  children: React.ReactNode;
  submit?: string;
  className?: string;
}) {
  const [state, run, pending] = useActionState(action, undefined);
  return (
    <form action={run} className={className}>
      {children}
      {state?.error && <p className="notice bad">{state.error}</p>}
      {state?.ok && <p className="notice">{state.ok}</p>}
      <button className="btn primary" disabled={pending}>{pending ? "Saving…" : submit}</button>
    </form>
  );
}
