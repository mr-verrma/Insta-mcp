# Instagram MCP Server

Remote HTTP MCP server that exposes Instagram management tools backed by the Meta Graph API.

## Setup

```bash
npm install
cp .env.example .env
npm run dev
```

Set these environment variables before running:

```bash
META_ACCESS_TOKEN=your_long_lived_meta_access_token
IG_USER_ID=your_instagram_business_or_creator_account_id
GRAPH_VERSION=v21.0
```

Optional:

```bash
APP_API_KEY=choose_a_random_secret
ENABLE_WRITE_TOOLS=false
```

If `APP_API_KEY` is set, clients must send:

```text
Authorization: Bearer <APP_API_KEY>
```

## Endpoints

```text
POST /mcp
GET /healthz
```

For ChatGPT custom apps, deploy this server to a public HTTPS URL and use:

```text
https://your-domain.com/mcp
```

## Tools

- `get_instagram_account`
- `get_recent_instagram_posts`
- `get_instagram_post_insights`
- `get_instagram_post_comments`
- `draft_caption`
- `draft_reply_to_comment`
- `create_instagram_image_post`

Publishing is disabled unless `ENABLE_WRITE_TOOLS=true`.
