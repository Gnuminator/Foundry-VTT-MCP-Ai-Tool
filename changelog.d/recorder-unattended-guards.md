### Discord bot

- **A forgotten recording stops by itself:** the recorder stops and converts after 20 minutes with nobody in the voice channel (`FOUNDRY_AI_REC_EMPTY_MINUTES`) and at 8 hours whatever happens (`FOUNDRY_AI_REC_MAX_HOURS`), and says why in the GM channel.
- **No audio when people were there:** a recording that ends with zero tracks although people were in the channel now sends the owner a DM and a line in the GM channel, and the folder gets an empty convert report so the pull and the unpulled-recordings DM see it.
- **`/record start` checks disk space:** below 2 GB free (`FOUNDRY_AI_REC_MIN_FREE_GB`) it refuses and says how much is free.
- **Other bots never get a track:** a music or dice bot speaking in the channel is skipped by the recorder.
- **Fix:** the recorder is built before the health timer starts, so a failed build leaves no timer behind.
