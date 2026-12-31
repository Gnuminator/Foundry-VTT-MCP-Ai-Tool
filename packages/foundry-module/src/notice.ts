/** Notice (I-231): a marked place tells the first sharp character something. Installs its parts. */
import { MODULE_ID } from './constants.js';
import { installNoticeCard } from './notice-card.js';
import { installNoticeMap } from './notice-map.js';
import { installNoticeTrigger } from './notice-trigger.js';
import { openSpotWindow } from './notice-window.js';

/** Never throws: a fault here must not stop the rest of the module's `ready` work. */
export function installNotice(): void {
  try {
    installNoticeCard();
    installNoticeMap(regionId => {
      openSpotWindow(regionId).catch((error: unknown) =>
        console.warn('Notice window failed:', error)
      );
    });
    installNoticeTrigger();
  } catch (error) {
    console.warn(`[${MODULE_ID}] Could not set up Notice:`, error);
  }
}
