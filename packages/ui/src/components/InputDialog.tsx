import { useCallback, useEffect, useRef, useState } from 'react';

/** Fragt einen Text ab. null = abgebrochen. Ersatz für window.prompt(), das es in Electron nicht gibt. */
export type AskText = (label: string, options?: { initial?: string; secret?: boolean }) => Promise<string | null>;

interface Request {
  label: string;
  initial: string;
  secret: boolean;
  resolve: (value: string | null) => void;
}

export function useInputDialog() {
  const [request, setRequest] = useState<Request | null>(null);
  const ask = useCallback<AskText>(
    (label, options) =>
      new Promise((resolve) =>
        setRequest({ label, initial: options?.initial ?? '', secret: options?.secret ?? false, resolve }),
      ),
    [],
  );
  const dialog = request && (
    <InputDialog
      request={request}
      onClose={(value) => {
        setRequest(null);
        request.resolve(value);
      }}
    />
  );
  return { ask, dialog };
}

function InputDialog({ request, onClose }: { request: Request; onClose: (value: string | null) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [value, setValue] = useState(request.initial);
  useEffect(() => {
    const el = ref.current;
    if (el && !el.open) el.showModal();
  }, []);

  return (
    <dialog ref={ref} className="card input-dialog" onCancel={(e) => { e.preventDefault(); onClose(null); }}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (value.trim()) onClose(value.trim());
        }}
      >
        <label>
          <div className="title">{request.label}</div>
          <input
            autoFocus
            type={request.secret ? 'password' : 'text'}
            value={value}
            onFocus={(e) => e.target.select()}
            onChange={(e) => setValue(e.target.value)}
          />
        </label>
        <div className="actions">
          <button type="button" onClick={() => onClose(null)}>Abbrechen</button>
          <button type="submit" className="primary" disabled={!value.trim()}>Speichern</button>
        </div>
      </form>
    </dialog>
  );
}
