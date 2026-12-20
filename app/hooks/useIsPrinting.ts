import { useEffect, useState } from "react";
import { flushSync } from "react-dom";

/**
 * Hook that returns true while the browser prepares or shows a print preview.
 * The update is applied synchronously in the "beforeprint" event so that the
 * printed page uses the re-rendered output.
 *
 * @returns true while printing.
 */
export default function useIsPrinting(): boolean {
  const [isPrinting, setIsPrinting] = useState(false);

  useEffect(() => {
    const handleBeforePrint = () => flushSync(() => setIsPrinting(true));
    const handleAfterPrint = () => setIsPrinting(false);

    window.addEventListener("beforeprint", handleBeforePrint);
    window.addEventListener("afterprint", handleAfterPrint);
    return () => {
      window.removeEventListener("beforeprint", handleBeforePrint);
      window.removeEventListener("afterprint", handleAfterPrint);
    };
  }, []);

  return isPrinting;
}
