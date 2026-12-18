import preload from './preload.cjs' with { type: 'text' }
import controller from './desktop-control.cjs' with { type: 'text' }
import browserController from './browser-control.cjs' with { type: 'text' }
import commands from '../vendor/opensky/app/commands.js' with { type: 'text' }
import cost from '../vendor/opensky/app/controls/cost.js' with { type: 'text' }
import capture from '../vendor/opensky/app/headless/capture.js' with { type: 'text' }
import open from '../vendor/opensky/app/headless/open.js' with { type: 'text' }
import runner from '../vendor/opensky/app/headless/runner.js' with { type: 'text' }
import gnome from '../vendor/opensky/app/gnome.js' with { type: 'text' }
import gnomePortal from '../vendor/opensky/app/gnome-portal.py' with { type: 'text' }
import inputGuard from '../vendor/opensky/app/input-guard.js' with { type: 'text' }
import languages from '../vendor/opensky/app/languages.js' with { type: 'text' }
import linux from '../vendor/opensky/app/linux.js' with { type: 'text' }
import native from '../vendor/opensky/app/native.js' with { type: 'text' }
import phrases from '../vendor/opensky/app/phrases.json'
import share from '../vendor/opensky/app/share.js' with { type: 'text' }
import shortcuts from '../vendor/opensky/app/shortcuts.js' with { type: 'text' }
import wayland from '../vendor/opensky/app/wayland.js' with { type: 'text' }
import windowsApps from '../vendor/opensky/app/windows-apps.js' with { type: 'text' }
import { OPEN_SKY_LICENSE, OPEN_SKY_UPSTREAM } from './opensky-attribution.ts'

const phrasesText = JSON.stringify(phrases)

/** 桌面壳需要的 OpenSky 运行期与预加载桥文本；由构建方内联，不依赖安装后的散文件。 */
export const DESKTOP_RUNTIME_FILES: Readonly<Record<string, string>> = {
  'desktop/preload.cjs': preload,
  'desktop/desktop-control.cjs': controller,
  'desktop/browser-control.cjs': browserController,
  'desktop/opensky/LICENSE': OPEN_SKY_LICENSE,
  'desktop/opensky/UPSTREAM.md': OPEN_SKY_UPSTREAM,
  'desktop/opensky/commands.js': commands,
  'desktop/opensky/controls/cost.js': cost,
  'desktop/opensky/headless/capture.js': capture,
  'desktop/opensky/headless/open.js': open,
  'desktop/opensky/headless/runner.js': runner,
  'desktop/opensky/gnome-portal.py': gnomePortal,
  'desktop/opensky/gnome.js': gnome,
  'desktop/opensky/input-guard.js': inputGuard,
  'desktop/opensky/languages.js': languages,
  'desktop/opensky/linux.js': linux,
  'desktop/opensky/native.js': native,
  'desktop/opensky/phrases.json': `${phrasesText}\n`,
  'desktop/opensky/share.js': share,
  'desktop/opensky/shortcuts.js': shortcuts,
  'desktop/opensky/wayland.js': wayland,
  'desktop/opensky/windows-apps.js': windowsApps,
}
