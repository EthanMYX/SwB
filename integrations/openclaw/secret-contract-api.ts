import {
  collectConditionalChannelFieldAssignments,
  createChannelSecretContract,
  hasConfiguredSecretInputValue,
} from "openclaw/plugin-sdk/channel-secret-basic-runtime"

export const { secretTargetRegistryEntries, collectRuntimeConfigAssignments } =
  createChannelSecretContract({
    channelKey: "swb",
    channel: ["key"],
    account: ["key"],
    hasImplicitDefaultAccount: ({ channel, defaults }) => hasConfiguredSecretInputValue(channel.key, defaults),
    collect(params) {
      collectConditionalChannelFieldAssignments({
        ...params,
        field: "key",
        topLevelActiveWithoutAccounts: true,
        topLevelInheritedAccountActive: ({ accountId, account, enabled }) =>
          enabled && accountId === "default" && !Object.hasOwn(account, "key"),
        accountActive: ({ enabled }) => enabled,
        topInactiveReason: "Enable the default SwB account.",
        accountInactiveReason: "Enable the SwB account.",
      })
    },
  })
