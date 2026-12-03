### Pi bot container health

- **The Discord bot container's health now asks the bot's status endpoint:** the health check calls `/status` on the port in `FOUNDRY_AI_BOT_STATUS_PORT` (the same value the bot and the dashboard's Recorder dot use). A bot that is running but whose endpoint does not answer now shows as unhealthy instead of healthy. With the port unset the check stays the old process check. Tests cover an answer, no answer and an unset or invalid port (pi-compose-bot-healthcheck).
