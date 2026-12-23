import type { SettingsPatch, Theme } from "../domain/types";
import type { Config, Peers } from "../store";
import { Section, Segmented } from "./fields";
import { Devices, SyncForm } from "./Sync";

type Set = (patch: SettingsPatch) => Promise<boolean>;

/** This device's sync folder and name, and the devices seen in it. */
export function SyncDevices({ config, peers, onSaveConfig }: { config: Config; peers: Peers; onSaveConfig: (config: Config) => Promise<void> }) {
  return (
    <>
      <Devices config={config} peers={peers} />
      <section>
        <h2 className="mb-2 px-1 text-xs font-medium tracking-wide text-muted uppercase">Sync</h2>
        <SyncForm key={`${config.dir}|${config.device}`} saved={config} initial={config} action="Save" onSave={onSaveConfig} />
      </section>
    </>
  );
}

const THEMES: Theme[] = ["system", "light", "dark"];

export function Appearance({ theme, set }: { theme: Theme; set: Set }) {
  return (
    <Section title="Look">
      <div className="flex items-center gap-3 px-4 py-2.5">
        <span className="flex-1">Theme</span>
        <Segmented options={THEMES} value={theme} onChange={(theme) => set({ theme })} label={(name) => name} className="text-sm capitalize [&>button]:min-h-9 [&>button]:flex-auto [&>button]:px-3" />
      </div>
    </Section>
  );
}
