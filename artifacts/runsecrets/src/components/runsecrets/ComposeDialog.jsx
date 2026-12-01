import { useCallback, useEffect, useRef, useState } from "react";
import Composer from "./Composer";

export default function ComposeDialog({ open, quotePost = null, communityId = null, communityName = null, communityVisibility = "public", onClose }) {
  const dialogRef = useRef(null);
  const [sending, setSending] = useState(false);
  const updateSending = useCallback((value) => setSending(value), []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previousOverflow; };
  }, [open]);

  const close = () => {
    if (sending) return;
    dialogRef.current?.close();
  };

  return <dialog
    ref={dialogRef}
    className="compose-dialog"
    aria-label="Create a post"
    onClose={onClose}
    onCancel={(event) => { if (sending) event.preventDefault(); }}
    onClick={(event) => { if (event.target === dialogRef.current) close(); }}
  >
    <div className="compose-dialog-panel">
      <Composer open={open} quotePost={quotePost} communityId={communityId} communityName={communityName} communityVisibility={communityVisibility} onClose={close} onSendingChange={updateSending} onPublished={() => { setSending(false); dialogRef.current?.close(); }}/>
    </div>
  </dialog>;
}
