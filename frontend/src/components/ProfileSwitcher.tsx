import { Select } from "@base-ui/react/select";
import { Check, ChevronsUpDown } from "lucide-react";
import { useApp } from "../lib/context";
import type { ProfileId } from "../lib/types";

export function ProfileSwitcher() {
  const { profiles, profile, setProfile } = useApp();
  const items = profiles.map((p) => ({ value: p.id, label: p.label }));

  return (
    <Select.Root
      items={items}
      value={profile}
      onValueChange={(v) => {
        if (v) setProfile(v as ProfileId);
      }}
    >
      <Select.Label className="sr-only">Company preset</Select.Label>
      <Select.Trigger
        className="btn btn-secondary w-full min-w-0 justify-between gap-2 px-2.5 font-medium"
        data-testid="profile-switcher"
        aria-label="Company preset"
      >
        <span className="flex min-w-0 items-center gap-2">
          <span className="dot text-accent-ink" aria-hidden />
          <Select.Value className="truncate" />
        </span>
        <Select.Icon className="flex text-ink-3">
          <ChevronsUpDown aria-hidden />
        </Select.Icon>
      </Select.Trigger>
      <Select.Portal>
        <Select.Positioner className="z-[60]" sideOffset={4} align="start" collisionPadding={8} alignItemWithTrigger={false}>
          <Select.Popup className="select-popup">
            <Select.List>
              {profiles.map((p) => (
                <Select.Item key={p.id} value={p.id} className="select-item" data-testid={`profile-option-${p.id}`}>
                  <Select.ItemIndicator className="flex text-accent-ink">
                    <Check width={16} height={16} aria-hidden />
                  </Select.ItemIndicator>
                  <span className="col-start-2 min-w-0">
                    <Select.ItemText className="block font-medium">{p.label}</Select.ItemText>
                    <span className="block text-xs text-ink-2">{p.company_archetype}</span>
                  </span>
                </Select.Item>
              ))}
            </Select.List>
          </Select.Popup>
        </Select.Positioner>
      </Select.Portal>
    </Select.Root>
  );
}
