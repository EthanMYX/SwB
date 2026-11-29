import { translate } from "../i18n/runtime.js"

const capy = "Capy"

export function displayReference(value: string, fallback = translate("common.capyThread", { product: capy })): string {
  const named = /^(?:captain|thread) (.+) \(jam_[\w-]+\)$/i.exec(value)
  return (named?.[1] ?? value)
    .replace(/\s+\(jam_[\w-]+\)/gi, "")
    .replace(/\b(?:(?:[\w-]+:)?(captain|thread):|(captain|thread) )?jam_[\w-]+/gi,
      (_match, addressKind?: string, describedKind?: string) => {
        const kind = (addressKind ?? describedKind)?.toLowerCase()
        return kind === "captain" ? translate("identity.capyCaptain", { product: capy }) : kind === "thread" ? translate("common.capyThread", { product: capy }) : fallback
      })
}
