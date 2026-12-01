import { createContext, useContext } from "react"
import { isObject } from "@/lib/api"

export const issueFields = ["title", "summary", "what_happened", "expected", "steps", "notes"] as const
export type IssueField = typeof issueFields[number]
export type IssueValues = Record<IssueField, string>
export type IssueDraft = IssueValues & { id: string; agent: string; created_at: number; notice: string | null }
export type IssueReport = {
  repo_url: string
  diagnostics: { text: string; fields: Record<string, unknown> }
  drafts: IssueDraft[]
}
export type IssueLink = { url: string; trimmed: boolean; diagnostics: string; fields: IssueValues }

export type IssueTarget = { notice?: string | null; draft?: string | null }

export const emptyIssue: IssueValues = { title: "", summary: "", what_happened: "", expected: "", steps: "", notes: "" }

function isValues(value: unknown): value is IssueValues {
  return isObject(value) && issueFields.every(field => typeof value[field] === "string")
}

function isDraft(value: unknown): value is IssueDraft {
  return isObject(value) && typeof value.id === "string" && typeof value.agent === "string"
    && typeof value.created_at === "number" && Number.isFinite(value.created_at)
    && (value.notice == null || typeof value.notice === "string") && isValues(value)
}

export function isIssueReport(value: unknown): value is IssueReport {
  return isObject(value) && typeof value.repo_url === "string"
    && isObject(value.diagnostics) && typeof value.diagnostics.text === "string" && isObject(value.diagnostics.fields)
    && Array.isArray(value.drafts) && value.drafts.every(isDraft)
}

export function isIssueLink(value: unknown): value is IssueLink {
  return isObject(value) && typeof value.url === "string" && value.url.startsWith("https://github.com/")
    && typeof value.trimmed === "boolean" && typeof value.diagnostics === "string" && isValues(value.fields)
}

export function isEmptyResponse(value: unknown): value is undefined {
  return value === undefined
}

export const IssueReportContext = createContext<((target?: IssueTarget) => void) | null>(null)

export function useIssueReport() {
  return useContext(IssueReportContext)
}
