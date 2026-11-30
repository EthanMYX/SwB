import { queryOptions } from "@tanstack/react-query"
import type { ServerMessageFields } from "../i18n/runtime.js"
import { isObject, requestJson } from "./api.js"

type UpdateStatus = {
  current: string
  available: string | null
  action: string | null
  reason: string | null
  can_apply: boolean
  started: boolean
  help_url: string
} & ServerMessageFields<"action">

function isUpdateStatus(value: unknown): value is UpdateStatus {
  return isObject(value) && typeof value.current === "string"
    && (value.available === null || typeof value.available === "string")
    && (value.action === null || typeof value.action === "string")
    && (value.reason === null || typeof value.reason === "string")
    && typeof value.can_apply === "boolean" && typeof value.started === "boolean"
    && typeof value.help_url === "string"
}

export const updateQuery = queryOptions({
  queryKey: ["update"],
  queryFn: ({ signal }) => requestJson("/api/update", isUpdateStatus, { signal }),
  refetchInterval: query => query.state.data?.started ? 5_000 : false,
})

export function requestUpdate(csrf: string) {
  return requestJson("/api/update", isUpdateStatus, { method: "POST", csrf })
}
