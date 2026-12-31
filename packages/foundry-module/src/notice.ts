/** Notice (I-231): a marked place tells the first sharp character something. Installs its parts. */
import { installNoticeCard } from './notice-card.js';
import { installNoticeMap } from './notice-map.js';
import { installNoticeTrigger } from './notice-trigger.js';
import { openSpotWindow } from './notice-window.js';

export function installNotice(): void {
  installNoticeCard();
  installNoticeMap(regionId => {
    openSpotWindow(regionId).catch((error: unknown) =>
      console.warn('Notice window failed:', error)
    );
  });
  installNoticeTrigger();
}
