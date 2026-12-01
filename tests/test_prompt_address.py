from switchboard.doc_links import rewrite_doc_links


def test_prompts_carry_the_server_address():
    text = "Ask me to enter `https://swb.example.com/mcp` as the SwB MCP address."
    assert "https://swb.owner.test/mcp" in rewrite_doc_links(text, "https://swb.owner.test")
    assert rewrite_doc_links(text, None) == text
