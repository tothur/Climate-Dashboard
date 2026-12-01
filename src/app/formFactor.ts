import { useEffect, useState } from "react";

/**
 * The iPhone Duo screen the page is on, as detected by the inline script in
 * index.html: "duo-outer" (cover screen), "duo-inner" (unfolded screen) or null
 * (every other device, desktop and tablet included).
 */
export type FormFactor = "duo-outer" | "duo-inner" | null;

function readFormFactor(): FormFactor {
  if (typeof document === "undefined") return null;
  const value = document.documentElement.getAttribute("data-form-factor");
  return value === "duo-outer" || value === "duo-inner" ? value : null;
}

/** Follows data-form-factor on <html>, which changes when the Duo folds or unfolds. */
export function useFormFactor(): FormFactor {
  const [formFactor, setFormFactor] = useState<FormFactor>(readFormFactor);
  useEffect(() => {
    const observer = new MutationObserver(() => setFormFactor(readFormFactor()));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-form-factor"] });
    setFormFactor(readFormFactor());
    return () => observer.disconnect();
  }, []);
  return formFactor;
}
