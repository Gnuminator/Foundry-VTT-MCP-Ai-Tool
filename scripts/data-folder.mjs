// Where the folders at the root of the drive live (FoundryAI, FoundryCampaign, FoundryCampaign611,
// FoundryCampaignKit, FoundryPlanB, FoundryPlanB-drill2, FoundryTest, FoundryTestB, FoundryTestC,
// FoundryTest-archive): C:\<name> until they are moved, <FVTT_DATA_DIR>\<name> after. The same rule
// as rootFolder() in shared/src/root-folders.ts and Get-RootFolder in scripts/data-folder.ps1.
import { existsSync } from 'node:fs';
import path from 'node:path';

const ROOT_RE =
  /^C:[\\/]+(Foundry(?:AI|Campaign(?:611|Kit)?|PlanB(?:-drill2)?|Test(?:B|C|-archive)?))(?:[\\/]+(.*))?$/;

/** @param {string} name @param {string | undefined} [dataDir] @param {string} [legacyBase] */
export function rootFolder(name, dataDir = process.env.FVTT_DATA_DIR, legacyBase = 'C:\\') {
  const legacy = path.join(legacyBase, name);
  if (!dataDir || !path.isAbsolute(dataDir)) return legacy;
  const moved = path.join(dataDir, name);
  return existsSync(moved) || !existsSync(legacy) ? moved : legacy;
}

/**
 * Maps `C:\<name>\...` (as machine-paths.json writes it) to where that folder is now; any other
 * path comes back unchanged.
 * @param {string} p @param {string | undefined} [dataDir] @param {string} [legacyBase]
 */
export function resolveRootPath(p, dataDir = process.env.FVTT_DATA_DIR, legacyBase = 'C:\\') {
  const m = ROOT_RE.exec(p);
  if (!m) return p;
  const base = rootFolder(m[1], dataDir, legacyBase);
  // No data folder at all: the path as written, so a path built for another host (the CI runner's)
  // is not rewritten with this host's separators.
  if (!dataDir || !path.isAbsolute(dataDir)) return p;
  return m[2] ? path.join(base, m[2]) : base;
}
