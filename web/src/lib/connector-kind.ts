export const connectorBrands = {
  slack: "Slack",
  discord: "Discord",
  telegram: "Telegram",
  lark: "Feishu / Lark",
  matrix: "Matrix",
  wechat: "WeChat ClawBot",
  imessage: "iMessage",
  github: "GitHub",
  weChatApp: "WeChat",
} as const

export function connectorKind(kind?: string | null) {
  switch (kind?.toLowerCase().replaceAll("_", "-")) {
    case "slack": return "slack"
    case "discord": return "discord"
    case "telegram": return "telegram"
    case "lark": return "lark"
    case "matrix": return "matrix"
    case "github": return "github"
    case "webhook": return "webhook"
    case "chatgpt":
    case "openai": return "chatgpt"
    case "dot":
    case "dots": return "dots"
    case "muse":
    case "muse-code": return "muse"
    default: return undefined
  }
}
