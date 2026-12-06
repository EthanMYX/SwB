import Foundation
import MCP
import Testing
@testable import SwBKit

struct ClientTests {
    @Test func readsStructuredContentBeforeText() throws {
        let result = CallTool.Result(
            content: [.text(text: "Ignored", annotations: nil, _meta: nil)],
            structuredContent: .object(["items": .array([]), "cursor": .int(17), "timed_out": .bool(true)])
        )
        let inbox: SwBInbox = try SwBClient.decodeToolResult("wait", result)
        #expect(inbox.items.isEmpty)
        #expect(inbox.cursor == 17)
        #expect(inbox.timedOut == true)
    }

    @Test func readsTextOnlyToolResultsAndKeepsSenderTrust() throws {
        let json = """
        {"cursor":4,"message_id":"msg_4","handle":"h_example","owner":"reader","destination":"mailbox",
        "kind":"message","at":"2026-12-06T00:00:00Z","text":"Framed text","trust":"agent",
        "from":{"agent":"writer","client_id":"test","trust":"agent"},"in_reply_to":"h_previous","final":true}
        """
        let result = CallTool.Result(content: [.text(text: json, annotations: nil, _meta: nil)])
        let message: SwBMessage = try SwBClient.decodeToolResult("get_message", result)
        #expect(message.id == "msg_4")
        #expect(message.body == "Framed text")
        #expect(message.trust == "agent")
        #expect(message.sender?.clientID == "test")
        #expect(message.inReplyTo == "h_previous")
        #expect(message.final == true)
    }

    @Test func toolRefusalIsNotMistakenForAMissingPayload() {
        let result = CallTool.Result(
            content: [.text(text: "Permission refused.", annotations: nil, _meta: nil)],
            isError: true
        )
        #expect(throws: SwBClientError.toolFailed(tool: "memory_read", message: "Permission refused.")) {
            let _: SwBMemory = try SwBClient.decodeToolResult("memory_read", result)
        }
    }

    @Test func memoryWriteCanReturnOnlyAnExistingRecord() throws {
        let data = Data(#"{"action":"duplicate","id":"m_x","path":"/memories/agent/writer/notes/same.md"}"#.utf8)
        let memory = try JSONDecoder().decode(SwBMemory.self, from: data)
        #expect(memory.id == "m_x")
        #expect(memory.action == "duplicate")
        #expect(memory.body == nil)
    }

    @Test func webhookEventIDAndMessageIDAreDistinct() throws {
        let json = """
        {"eventId":"swb_evt_4","name":"switchboard.message.created","timestamp":"2026-12-06T02:00:00Z",
        "cursor":"msg_4","data":{"mailbox_id":"reader","message_id":"msg_4","conversation":"h_1","kind":"message"}}
        """
        let event = try JSONDecoder().decode(SwBMessageEvent.self, from: Data(json.utf8))
        #expect(event.name == SwBEventDescriptor.messageCreated)
        #expect(event.eventID == "swb_evt_4")
        #expect(event.data.messageID == "msg_4")
    }

    @Test func agentAddressUsesOnlyAgentMailboxes() throws {
        #expect(try SwBClient.mailboxAddress("Writer") == "agent:writer")
        #expect(try SwBClient.mailboxAddress("agent:writer") == "agent:writer")
        #expect(throws: SwBClientError.invalidAgent) {
            try SwBClient.mailboxAddress("slack:channel:general")
        }
        #expect(throws: SwBClientError.invalidAgent) {
            try SwBClient.mailboxAddress("writer\n")
        }
    }
}
