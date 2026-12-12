const sdk = require('node:module').createRequire(
  require('node:path').resolve('release/design-check/mcp-validation/package.json')
)
const { Client } = sdk('@modelcontextprotocol/sdk/client/index.js')
const { StreamableHTTPClientTransport } = sdk('@modelcontextprotocol/sdk/client/streamableHttp.js')
const assert = require('node:assert/strict')
module.exports = async function test(config) {
  const client = new Client({ name: 'studio-planner-smoke', version: '1' })
  const { url, headers } = JSON.parse(config).mcpServers.studio_planner
  try {
    await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers } }))
    const { tools } = await client.listTools()
    assert.equal(tools.length, 4)
    for (const tool of tools) {
      const result = await client.callTool({ name: tool.name, arguments: {} })
      assert(result.structuredContent)
      if (tool.name === 'studio_capacity') assert.equal(result.structuredContent.items[0].person, '主机人员')
    }
    console.log('PASS official MCP SDK initialize, listTools and four tool calls')
  } finally {
    await client.close()
  }
}
