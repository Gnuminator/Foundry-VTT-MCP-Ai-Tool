/** I-186: the slash commands for player lookups, answered from revealed handouts only (lookup.ts). */

import { SlashCommandBuilder } from 'discord.js';

import { da } from './i18n.js';

export const LOOKUP_COMMANDS = [
  new SlashCommandBuilder()
    .setName('recap')
    .setDescription('The latest recap the GM has shared')
    .setDescriptionLocalizations(da('Det seneste resumé, GM har delt')),
  new SlashCommandBuilder()
    .setName('npc')
    .setDescription('What the party knows about a person')
    .setDescriptionLocalizations(da('Hvad gruppen ved om en person'))
    .addStringOption(o =>
      o
        .setName('name')
        .setDescription('The name to look up')
        .setDescriptionLocalizations(da('Navnet, der skal slås op'))
        .setRequired(true)
        .setMaxLength(100)
    ),
  new SlashCommandBuilder()
    .setName('rule')
    .setDescription('Look up a house rule or a shared rules page')
    .setDescriptionLocalizations(da('Slå en husregel eller en delt regelside op'))
    .addStringOption(o =>
      o
        .setName('words')
        .setDescription('What to look up, for example exhaustion or house')
        .setDescriptionLocalizations(da('Hvad der skal slås op, fx exhaustion eller house'))
        .setRequired(true)
        .setMaxLength(100)
    ),
  new SlashCommandBuilder()
    .setName('handouts')
    .setDescription('The handouts the GM has shared')
    .setDescriptionLocalizations(da('De handouts, GM har delt')),
];

export const LOOKUP_NAMES = new Set(LOOKUP_COMMANDS.map(c => c.name));
