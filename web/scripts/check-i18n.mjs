import { readdirSync, readFileSync } from "node:fs"
import { join, relative } from "node:path"
import { fileURLToPath } from "node:url"
import ts from "typescript"

const web = fileURLToPath(new URL("../", import.meta.url))
const src = join(web, "src")
const readJson = path => JSON.parse(readFileSync(path, "utf8"))
const { locales, defaultLocale } = readJson(join(web, "../docs/i18n/glossary.json"))
const catalogs = Object.fromEntries(locales.map(locale => [
  locale, readJson(join(src, "i18n/messages", `${locale}.json`)),
]))
const source = catalogs[defaultLocale]
const keys = Object.keys(source)
const problems = []
const flags = process.argv.slice(2)
if (flags.length > 1 || flags.some(flag => flag !== "--skip-untranslated" && flag !== "--untranslated-only")) {
  throw new Error("Usage: npm run check:i18n -- [--skip-untranslated | --untranslated-only]")
}

const plural = /\.(zero|one|two|few|many|other)$/
const placeholders = value => [...new Set([...value.matchAll(/\{(\w+)\}/g)].map(([, name]) => name))].sort().join(",")

function checkCatalogs() {
  for (const locale of locales) {
    const catalog = catalogs[locale]
    const localeKeys = Object.keys(catalog)
    if (localeKeys.join("\n") !== [...localeKeys].sort().join("\n")) problems.push(`${locale}: keys must be sorted`)
    for (const key of keys) {
      if (!Object.hasOwn(catalog, key)) problems.push(`${locale}: missing ${key}`)
    }
    for (const key of localeKeys) {
      if (!/^[a-z][\dA-Za-z]*(?:\.[a-z][\dA-Za-z]*)+$/.test(key)) problems.push(`${locale}: invalid key ${key}`)
      if (!Object.hasOwn(source, key)) problems.push(`${locale}: unexpected ${key}`)
      const value = catalog[key]
      if (typeof value !== "string" || value.length === 0) problems.push(`${locale}: ${key} must be a nonempty string`)
      else if (typeof source[key] === "string" && placeholders(value) !== placeholders(source[key])) {
        problems.push(`${locale}: placeholders differ in ${key}`)
      }
      if (plural.test(key) && !Object.hasOwn(catalog, key.replace(plural, ".other"))) {
        problems.push(`${locale}: ${key} needs an other form`)
      }
    }
  }
}

function checkUntranslated() {
  const allowlist = readJson(join(src, "i18n/untranslated.json"))
  for (const [key, entry] of Object.entries(allowlist)) {
    if (!Object.hasOwn(source, key) || typeof entry?.reason !== "string" || !entry.reason.trim()) {
      problems.push(`untranslated.json: ${key} needs a source key and a reason`)
    }
    if (entry?.locales !== undefined && (!Array.isArray(entry.locales) || entry.locales.some(locale => !locales.includes(locale) || locale === defaultLocale))) {
      problems.push(`untranslated.json: ${key} lists an unknown locale`)
    }
  }
  const allowed = (key, locale) => Object.hasOwn(allowlist, key) && (allowlist[key].locales === undefined || allowlist[key].locales.includes(locale))
  for (const locale of locales) {
    if (locale === defaultLocale) continue
    const identical = keys.filter(key => catalogs[locale][key] === source[key] && !allowed(key, locale))
    if (identical.length) {
      const sample = identical.slice(0, 8).join(", ")
      problems.push(`${locale}: ${identical.length} untranslated keys (${sample}${identical.length > 8 ? ", …" : ""})`)
    }
  }
}

const visibleProps = new Set([
  "alt", "aria-description", "aria-label", "aria-roledescription", "aria-valuetext", "description",
  "detail", "heading", "hint", "label", "message", "placeholder", "subtitle", "summary", "title",
])

function checkSources() {
  for (const file of readdirSync(src, { recursive: true }).sort()) {
    if (!/\.tsx?$/.test(file) || file.startsWith("i18n/")) continue
    const path = join(src, file)
    const sourceFile = ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true)
    const emitted = new Set()

    function flag(node, text) {
      if (!text.trim() || emitted.has(node)) return
      if (/\/\*\s*i18n-literal\s*\*\/\s*$/.test(sourceFile.text.slice(node.getFullStart(), node.getStart(sourceFile)))) return
      const { line, character } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile))
      problems.push(`${relative(web, path)}:${line + 1}:${character + 1}: unlocalized ${JSON.stringify(text.trim())}`)
      emitted.add(node)
    }

    function checkExpression(node) {
      if (!node) return
      if (ts.isStringLiteralLike(node)) flag(node, node.text)
      else if (ts.isTemplateExpression(node)) {
        flag(node, [node.head.text, ...node.templateSpans.map(span => span.literal.text)].join(" "))
        for (const span of node.templateSpans) checkExpression(span.expression)
      } else if (ts.isConditionalExpression(node)) {
        checkExpression(node.whenTrue)
        checkExpression(node.whenFalse)
      } else if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isNonNullExpression(node)
          || ts.isSatisfiesExpression(node)) checkExpression(node.expression)
      else if (ts.isArrayLiteralExpression(node)) node.elements.forEach(checkExpression)
      else if (ts.isBinaryExpression(node)) {
        const operator = node.operatorToken.kind
        if (operator === ts.SyntaxKind.AmpersandAmpersandToken) checkExpression(node.right)
        else if ([ts.SyntaxKind.PlusToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken].includes(operator)) {
          checkExpression(node.left)
          checkExpression(node.right)
        }
      }
    }

    function visit(node) {
      if (ts.isJsxText(node)) flag(node, node.text)
      else if (ts.isJsxAttribute(node) && visibleProps.has(node.name.getText(sourceFile))) {
        if (node.initializer && ts.isStringLiteral(node.initializer)) flag(node.initializer, node.initializer.text)
        else if (node.initializer && ts.isJsxExpression(node.initializer)) checkExpression(node.initializer.expression)
      } else if (ts.isJsxExpression(node) && !ts.isJsxAttribute(node.parent)) {
        checkExpression(node.expression)
      }
      ts.forEachChild(node, visit)
    }
    visit(sourceFile)
  }
}

if (!flags.includes("--untranslated-only")) {
  checkCatalogs()
  checkSources()
}
if (!flags.includes("--skip-untranslated")) checkUntranslated()
if (problems.length) {
  console.error(problems.join("\n"))
  process.exitCode = 1
} else {
  console.log(`Checked ${keys.length} messages in ${locales.length} locales`)
}
