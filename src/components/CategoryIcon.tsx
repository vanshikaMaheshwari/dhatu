import {
  IconBattery2,
  IconBlender,
  IconDeviceDesktop,
  IconDeviceLaptop,
  IconDeviceMobile,
  IconDeviceTablet,
  IconDeviceTv,
  IconPackage,
  IconPhone,
  IconPlug,
  IconPlugConnected,
  type Icon,
} from '@tabler/icons-react';

const ICONS: Record<string, Icon> = {
  phone: IconDeviceMobile,
  feature_phone: IconPhone,
  tablet: IconDeviceTablet,
  laptop: IconDeviceLaptop,
  desktop_pc: IconDeviceDesktop,
  charger: IconPlug,
  battery_li: IconBattery2,
  cable: IconPlugConnected,
  small_appliance: IconBlender,
  crt_tv: IconDeviceTv,
};

export function CategoryIcon({ slug, size = 28 }: { slug: string; size?: number }) {
  const I = ICONS[slug] ?? IconPackage;
  return (
    <span className="icon-tile" aria-hidden="true">
      <I size={size} stroke={2} />
    </span>
  );
}
