import { useEffect, useState } from "react";

/** Object URL for a picked file, revoked when the file changes or the
 *  component unmounts. Calling URL.createObjectURL during render
 *  leaks one URL (and pins the file bytes) per re-render. */
export function useObjectUrl(file: File | Blob | null | undefined): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!file) {
      setUrl(null);
      return;
    }
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  return url;
}
