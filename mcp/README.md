# notyeti-mcp

Lets an AI agent trade from your igloo. It gets a budget and your rules, and it can lose the permission at any time.

1. Make a key for the agent. Don't use your own.
2. In the app, under Igloo, enter the agent's address and a budget.
3. Clone this repository, run `npm install`, and add the server to your agent:

```json
{
  "mcpServers": {
    "not-yeti": {
      "command": "node",
      "args": ["mcp/src/main.ts"],
      "env": {
        "NOTYETI_KEY": "suiprivkey…",
        "NOTYETI_OWNER": "0x… (your address)",
        "NOTYETI_NETWORK": "testnet",
        "NOTYETI_SITE": "https://not-yeti.vercel.app"
      }
    }
  }
}
```

| Tool | What it does |
|---|---|
| `look` | Budget, coins, rules and frozen buys |
| `quote` | A price, and the rules the trade would break |
| `trade` | Buys, or sells what the agent bought itself |
| `freeze` | Puts a hot buy on ice, for the owner to decide |

The agent can't withdraw, change a rule, confirm a frozen buy, or sell coins you had before. Those aren't checks in this server. The contract refuses them.

`NOTYETI_NETWORK` is `testnet` or `mainnet`. Leave out `NOTYETI_SITE` and the agent pays its own gas.
