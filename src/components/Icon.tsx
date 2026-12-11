import React from 'react';

export type IconName =
  | 'school'
  | 'analytics'
  | 'forum'
  | 'person'
  | 'menu_book'
  | 'tune'
  | 'public'
  | 'notifications'
  | 'menu'
  | 'close'
  | 'play_arrow'
  | 'pause'
  | 'volume_up'
  | 'slow_motion_video'
  | 'replay'
  | 'replay_10'
  | 'forward_10'
  | 'skip_next'
  | 'mic'
  | 'stop'
  | 'stop_circle'
  | 'graphic_eq'
  | 'record_voice_over'
  | 'noise_aware'
  | 'bolt'
  | 'local_fire_department'
  | 'verified'
  | 'verified_user'
  | 'workspace_premium'
  | 'check'
  | 'check_circle'
  | 'bookmark'
  | 'bookmark_add'
  | 'bookmark_added'
  | 'favorite'
  | 'share'
  | 'search'
  | 'style'
  | 'translate'
  | 'spellcheck'
  | 'lightbulb'
  | 'send'
  | 'refresh'
  | 'delete_sweep'
  | 'sync'
  | 'schedule'
  | 'remove'
  | 'wifi_off'
  | 'cloud_done'
  | 'cloud_off'
  | 'cloud_upload'
  | 'download'
  | 'download_for_offline'
  | 'upload_file'
  | 'install_mobile'
  | 'explore'
  | 'bar_chart'
  | 'show_chart'
  | 'arrow_back'
  | 'arrow_forward'
  | 'expand_more'
  | 'local_cafe'
  | 'directions'
  | 'shopping_bag'
  | 'auto_stories'
  | 'flight_takeoff'
  | 'restaurant'
  | 'medical_services'
  | 'work'
  | 'chat_bubble'
  | 'hourglass_top'
  | 'open_in_new';

interface IconProps {
  name: IconName | string;
  className?: string;
  filled?: boolean;
  'aria-hidden'?: boolean;
}

export function Icon({
  name,
  className = 'w-5 h-5',
  filled = false,
  'aria-hidden': ariaHidden = true,
}: IconProps) {
  const common = {
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.75,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    className: `shrink-0 ${className}`,
    'aria-hidden': ariaHidden,
  };

  switch (name) {
    case 'school':
      return (
        <svg {...common}>
          <path d="M12 4L3 8.5L12 13L21 8.5L12 4Z" fill={filled ? 'currentColor' : 'none'} fillOpacity={filled ? 0.14 : 0} />
          <path d="M6 10.5V16C6 17.8 8.7 19.5 12 19.5C15.3 19.5 18 17.8 18 16V10.5" />
          <path d="M21 9V15" />
        </svg>
      );
    case 'analytics':
      return (
        <svg {...common}>
          <rect x="3.5" y="4" width="17" height="16" rx="3" fill={filled ? 'currentColor' : 'none'} fillOpacity={filled ? 0.12 : 0} />
          <path d="M8 15V12" />
          <path d="M12 15V9" />
          <path d="M16 15V11" />
        </svg>
      );
    case 'forum':
      return (
        <svg {...common}>
          <path d="M5 6.5C5 5.4 5.9 4.5 7 4.5H17C18.1 4.5 19 5.4 19 6.5V13.5C19 14.6 18.1 15.5 17 15.5H10L6 19V15.5H7C5.9 15.5 5 14.6 5 13.5V6.5Z" fill={filled ? 'currentColor' : 'none'} fillOpacity={filled ? 0.14 : 0} />
          <path d="M8.5 9.5H15.5" />
          <path d="M8.5 12.2H12.5" />
        </svg>
      );
    case 'person':
      return (
        <svg {...common}>
          <circle cx="12" cy="8.2" r="3.5" fill={filled ? 'currentColor' : 'none'} fillOpacity={filled ? 0.16 : 0} />
          <path d="M5.5 19.5C6.5 16.2 9 14.5 12 14.5C15 14.5 17.5 16.2 18.5 19.5" />
        </svg>
      );
    case 'menu_book':
    case 'auto_stories':
      return (
        <svg {...common}>
          <path d="M4 6.5C4 5.4 4.9 4.5 6 4.5H10.2C11.2 4.5 12 5.3 12 6.3V18.8C11.4 18.2 10.6 17.8 9.7 17.8H5.5C4.7 17.8 4 17.1 4 16.3V6.5Z" fill={filled ? 'currentColor' : 'none'} fillOpacity={filled ? 0.12 : 0} />
          <path d="M20 6.5C20 5.4 19.1 4.5 18 4.5H13.8C12.8 4.5 12 5.3 12 6.3V18.8C12.6 18.2 13.4 17.8 14.3 17.8H18.5C19.3 17.8 20 17.1 20 16.3V6.5Z" fill={filled ? 'currentColor' : 'none'} fillOpacity={filled ? 0.12 : 0} />
        </svg>
      );
    case 'tune':
      return (
        <svg {...common}>
          <path d="M4 7H14" />
          <path d="M18 7H20" />
          <circle cx="16" cy="7" r="2" />
          <path d="M4 12H7" />
          <path d="M11 12H20" />
          <circle cx="9" cy="12" r="2" />
          <path d="M4 17H13" />
          <path d="M17 17H20" />
          <circle cx="15" cy="17" r="2" />
        </svg>
      );
    case 'public':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="8.5" />
          <path d="M3.8 12H20.2" />
          <path d="M12 3.5C14.3 6 15.5 8.9 15.5 12C15.5 15.1 14.3 18 12 20.5C9.7 18 8.5 15.1 8.5 12C8.5 8.9 9.7 6 12 3.5Z" />
        </svg>
      );
    case 'notifications':
      return (
        <svg {...common}>
          <path d="M6.5 16.5H17.5L16.4 14.7C16.1 14.2 16 13.6 16 13V10C16 7.8 14.2 6 12 6C9.8 6 8 7.8 8 10V13C8 13.6 7.9 14.2 7.6 14.7L6.5 16.5Z" />
          <path d="M10.2 16.5C10.5 17.7 11.2 18.5 12 18.5C12.8 18.5 13.5 17.7 13.8 16.5" />
          <path d="M12 4.2V6" />
        </svg>
      );
    case 'menu':
      return (
        <svg {...common}>
          <path d="M4.5 7H19.5" />
          <path d="M4.5 12H19.5" />
          <path d="M4.5 17H19.5" />
        </svg>
      );
    case 'close':
      return (
        <svg {...common}>
          <path d="M6.5 6.5L17.5 17.5" />
          <path d="M17.5 6.5L6.5 17.5" />
        </svg>
      );
    case 'play_arrow':
      return (
        <svg {...common}>
          <path d="M7.5 5.5L18 12L7.5 18.5V5.5Z" fill={filled ? 'currentColor' : 'currentColor'} fillOpacity={filled ? 1 : 0.9} />
        </svg>
      );
    case 'pause':
      return (
        <svg {...common}>
          <rect x="7" y="5.5" width="3.2" height="13" rx="0.8" fill="currentColor" />
          <rect x="13.8" y="5.5" width="3.2" height="13" rx="0.8" fill="currentColor" />
        </svg>
      );
    case 'volume_up':
      return (
        <svg {...common}>
          <path d="M4.5 10V14H8L12.5 17.5V6.5L8 10H4.5Z" />
          <path d="M15.8 9.2C16.7 10.1 17.2 11 17.2 12C17.2 13 16.7 13.9 15.8 14.8" />
          <path d="M18.2 7.2C19.6 8.5 20.3 10.2 20.3 12C20.3 13.8 19.6 15.5 18.2 16.8" />
        </svg>
      );
    case 'slow_motion_video':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="8.2" strokeDasharray="3 2.5" />
          <path d="M10 9.2L15 12L10 14.8V9.2Z" fill="currentColor" stroke="none" />
        </svg>
      );
    case 'replay':
      return (
        <svg {...common}>
          <path d="M6 9.5C7.2 6.8 9.8 5.2 12.8 5.4C16.4 5.6 19.2 8.7 19 12.3C18.8 15.9 15.7 18.7 12.1 18.5C9.3 18.4 7 16.7 6 14.2" />
          <path d="M5.5 5.8V9.8H9.5" />
        </svg>
      );
    case 'replay_10':
      return (
        <svg {...common}>
          <path d="M6.5 9.2C7.8 6.8 10.2 5.4 13 5.5C16.6 5.7 19.2 8.8 19 12.4C18.8 16 15.7 18.7 12.1 18.5C9.6 18.4 7.5 17 6.4 15" />
          <path d="M5.8 5.5V9.5H9.8" />
          <path d="M10.4 13.5V10.5L9.5 11.2" />
          <rect x="12.5" y="10.5" width="2.5" height="3" rx="1" />
        </svg>
      );
    case 'forward_10':
      return (
        <svg {...common}>
          <path d="M17.5 9.2C16.2 6.8 13.8 5.4 11 5.5C7.4 5.7 4.8 8.8 5 12.4C5.2 16 8.3 18.7 11.9 18.5C14.4 18.4 16.5 17 17.6 15" />
          <path d="M18.2 5.5V9.5H14.2" />
          <path d="M10.4 13.5V10.5L9.5 11.2" />
          <rect x="12.5" y="10.5" width="2.5" height="3" rx="1" />
        </svg>
      );
    case 'skip_next':
      return (
        <svg {...common}>
          <path d="M6.5 6.5L14 12L6.5 17.5V6.5Z" fill="currentColor" />
          <path d="M17.5 6.5V17.5" />
        </svg>
      );
    case 'mic':
      return (
        <svg {...common}>
          <rect x="9.5" y="4.2" width="5" height="9.2" rx="2.5" />
          <path d="M6.5 11.5C6.5 14.5 8.9 16.8 12 16.8C15.1 16.8 17.5 14.5 17.5 11.5" />
          <path d="M12 16.8V20" />
          <path d="M9.2 20H14.8" />
        </svg>
      );
    case 'stop':
      return (
        <svg {...common}>
          <rect x="7" y="7" width="10" height="10" rx="1.8" fill="currentColor" />
        </svg>
      );
    case 'stop_circle':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="8.5" />
          <rect x="9.2" y="9.2" width="5.6" height="5.6" rx="1" fill="currentColor" />
        </svg>
      );
    case 'graphic_eq':
      return (
        <svg {...common}>
          <path d="M4.5 10.5V13.5" />
          <path d="M8.2 7.5V16.5" />
          <path d="M12 4.5V19.5" />
          <path d="M15.8 8V16" />
          <path d="M19.5 10.5V13.5" />
        </svg>
      );
    case 'record_voice_over':
      return (
        <svg {...common}>
          <circle cx="9.5" cy="8.5" r="3" />
          <path d="M4.5 18.5C5.2 15.8 7.1 14.3 9.5 14.3C11.9 14.3 13.8 15.8 14.5 18.5" />
          <path d="M16 7.5C17 8.4 17.5 9.4 17.5 10.5C17.5 11.6 17 12.6 16 13.5" />
          <path d="M18.6 5.5C20.2 7 21 8.7 21 10.5C21 12.3 20.2 14 18.6 15.5" />
        </svg>
      );
    case 'noise_aware':
      return (
        <svg {...common}>
          <path d="M5 13V11" />
          <path d="M8.5 15V9" />
          <path d="M12 18V6" />
          <path d="M15.5 15V9" />
          <path d="M19 13V11" />
        </svg>
      );
    case 'bolt':
      return (
        <svg {...common}>
          <path d="M13.2 3.8L6.8 13H12L10.8 20.2L17.2 11H12L13.2 3.8Z" fill={filled ? 'currentColor' : 'none'} fillOpacity={filled ? 0.16 : 0} />
        </svg>
      );
    case 'local_fire_department':
      return (
        <svg {...common}>
          <path
            d="M12.3 3.8C12.3 3.8 17.5 7.4 17.5 12.5C17.5 16.1 15.1 19 12 19C8.9 19 6.5 16.4 6.5 13C6.5 10.8 7.6 8.9 9 7.8C9 9.5 9.9 10.5 11 10.5C10.5 8.5 11.1 5.6 12.3 3.8Z"
            fill={filled ? 'currentColor' : 'none'}
            fillOpacity={filled ? 0.2 : 0}
          />
        </svg>
      );
    case 'verified':
      return (
        <svg {...common}>
          <path d="M12 3.5L14.5 5.2L17.5 5.2L18.5 8L20.5 10.2L19.5 13L20.5 15.8L18.5 18L17.5 20.8L14.5 20.8L12 22.5L9.5 20.8L6.5 20.8L5.5 18L3.5 15.8L4.5 13L3.5 10.2L5.5 8L6.5 5.2L9.5 5.2L12 3.5Z" fill={filled ? 'currentColor' : 'none'} fillOpacity={filled ? 0.12 : 0} />
          <path d="M9 13L11.2 15.2L15.2 10.8" />
        </svg>
      );
    case 'verified_user':
      return (
        <svg {...common}>
          <path d="M12 3.8L5.5 6.5V11.8C5.5 16.1 8.3 19.6 12 20.8C15.7 19.6 18.5 16.1 18.5 11.8V6.5L12 3.8Z" />
          <path d="M9.2 12.2L11.2 14.2L15 10.2" />
        </svg>
      );
    case 'workspace_premium':
      return (
        <svg {...common}>
          <circle cx="12" cy="9.5" r="5" />
          <path d="M10.2 9.5L11.5 10.8L14 8.2" />
          <path d="M9 13.8L7.5 20L12 17.8L16.5 20L15 13.8" />
        </svg>
      );
    case 'check':
      return (
        <svg {...common}>
          <path d="M5.5 12.5L10 17L18.5 7.5" />
        </svg>
      );
    case 'check_circle':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="8.5" fill={filled ? 'currentColor' : 'none'} fillOpacity={filled ? 0.12 : 0} />
          <path d="M8.5 12.2L10.8 14.5L15.5 9.8" />
        </svg>
      );
    case 'bookmark':
      return (
        <svg {...common}>
          <path d="M7 5.2C7 4.5 7.5 4 8.2 4H15.8C16.5 4 17 4.5 17 5.2V19.5L12 16.2L7 19.5V5.2Z" fill={filled ? 'currentColor' : 'none'} fillOpacity={filled ? 0.2 : 0} />
        </svg>
      );
    case 'bookmark_add':
      return (
        <svg {...common}>
          <path d="M7 5.2C7 4.5 7.5 4 8.2 4H14.5" />
          <path d="M17 11V19.5L12 16.2L7 19.5V5.2" />
          <path d="M17 4.5V8.5" />
          <path d="M15 6.5H19" />
        </svg>
      );
    case 'bookmark_added':
      return (
        <svg {...common}>
          <path d="M7 5.2C7 4.5 7.5 4 8.2 4H15.8C16.5 4 17 4.5 17 5.2V19.5L12 16.2L7 19.5V5.2Z" fill="currentColor" fillOpacity={0.18} />
          <path d="M9.8 10.5L11.3 12L14.5 8.8" />
        </svg>
      );
    case 'favorite':
      return (
        <svg {...common}>
          <path d="M12 19.2C12 19.2 4.8 14.7 4.8 9.4C4.8 7 6.7 5.2 9 5.2C10.4 5.2 11.4 5.9 12 6.8C12.6 5.9 13.6 5.2 15 5.2C17.3 5.2 19.2 7 19.2 9.4C19.2 14.7 12 19.2 12 19.2Z" fill={filled ? 'currentColor' : 'none'} fillOpacity={filled ? 0.22 : 0} />
        </svg>
      );
    case 'share':
      return (
        <svg {...common}>
          <circle cx="17.5" cy="6" r="2.2" />
          <circle cx="6.5" cy="12" r="2.2" />
          <circle cx="17.5" cy="18" r="2.2" />
          <path d="M8.5 10.9L15.4 7.1" />
          <path d="M8.5 13.1L15.4 16.9" />
        </svg>
      );
    case 'search':
      return (
        <svg {...common}>
          <circle cx="10.8" cy="10.8" r="6" />
          <path d="M15.3 15.3L19.5 19.5" />
        </svg>
      );
    case 'style':
      return (
        <svg {...common}>
          <rect x="6" y="4.5" width="11" height="14.5" rx="2" />
          <path d="M9.5 9H14" />
          <path d="M9.5 12.2H13" />
          <path d="M17 7.5L19.2 8.2C19.8 8.4 20.1 9.1 19.9 9.7L17.2 18" />
        </svg>
      );
    case 'translate':
      return (
        <svg {...common}>
          <path d="M4.5 6.5H12.5" />
          <path d="M8.5 4.5V6.5" />
          <path d="M11 6.5C10.2 9.6 8.2 12.2 5.2 14" />
          <path d="M6.8 9.5C7.9 11.2 9.4 12.6 11.3 13.6" />
          <path d="M13 19L16 11.5L19 19" />
          <path d="M14 16.6H18" />
        </svg>
      );
    case 'spellcheck':
      return (
        <svg {...common}>
          <path d="M5.5 13L8.5 5.5L11.5 13" />
          <path d="M6.6 10.6H10.4" />
          <path d="M12.5 16.8L14.8 19L19.5 13.8" />
        </svg>
      );
    case 'lightbulb':
      return (
        <svg {...common}>
          <path d="M9.5 16.5H14.5" />
          <path d="M10 19.2H14" />
          <path d="M9.2 16.5C9.2 14.9 7.2 13.6 7.2 10.5C7.2 7.7 9.4 5.5 12 5.5C14.6 5.5 16.8 7.7 16.8 10.5C16.8 13.6 14.8 14.9 14.8 16.5" />
        </svg>
      );
    case 'send':
      return (
        <svg {...common}>
          <path d="M4.5 19.2L20 12L4.5 4.8L6.8 12L4.5 19.2Z" />
          <path d="M6.8 12H13.5" />
        </svg>
      );
    case 'refresh':
      return (
        <svg {...common}>
          <path d="M18.5 9.5C17.2 7 14.6 5.5 11.8 5.6C8.1 5.7 5.2 8.8 5.4 12.5C5.6 16.2 8.7 19 12.4 18.8C15.1 18.7 17.3 17 18.3 14.6" />
          <path d="M18.8 5.6V9.6H14.8" />
        </svg>
      );
    case 'delete_sweep':
      return (
        <svg {...common}>
          <path d="M4.5 7H14.5" />
          <path d="M7.5 7V5.2C7.5 4.6 8 4.2 8.6 4.2H10.4C11 4.2 11.5 4.6 11.5 5.2V7" />
          <path d="M6 7L6.7 17.5C6.8 18.3 7.5 19 8.3 19H10.7C11.5 19 12.2 18.3 12.3 17.5L13 7" />
          <path d="M15.5 10.5H20" />
          <path d="M15.5 14H19" />
        </svg>
      );
    case 'sync':
      return (
        <svg {...common}>
          <path d="M6.2 10C7.2 7.2 9.8 5.5 12.8 5.7C15.4 5.9 17.5 7.5 18.3 9.8" />
          <path d="M18.6 6V10H14.6" />
          <path d="M17.8 14C16.8 16.8 14.2 18.5 11.2 18.3C8.6 18.1 6.5 16.5 5.7 14.2" />
          <path d="M5.4 18V14H9.4" />
        </svg>
      );
    case 'schedule':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="8.2" />
          <path d="M12 7.8V12.2L14.8 14" />
        </svg>
      );
    case 'remove':
      return (
        <svg {...common}>
          <path d="M6.5 12H17.5" />
        </svg>
      );
    case 'wifi_off':
      return (
        <svg {...common}>
          <path d="M4 4.5L20 19.5" />
          <path d="M4.8 10.2C7 8.4 9.5 7.5 12 7.5C14.7 7.5 17.3 8.5 19.4 10.4" />
          <path d="M7.8 13.6C9 12.7 10.5 12.2 12 12.2" />
          <circle cx="12" cy="17.5" r="1" fill="currentColor" stroke="none" />
        </svg>
      );
    case 'cloud_done':
      return (
        <svg {...common}>
          <path d="M7 17.5H17.2C19 17.5 20.5 16 20.5 14.2C20.5 12.6 19.3 11.3 17.8 11C17.2 8.2 14.8 6.2 11.8 6.2C8.6 6.2 6 8.8 6 12C4.6 12.4 3.5 13.7 3.5 15.2C3.5 16.5 5.1 17.5 7 17.5Z" />
          <path d="M9.8 12.8L11.5 14.5L15 11" />
        </svg>
      );
    case 'cloud_off':
      return (
        <svg {...common}>
          <path d="M4 4.5L20 19.5" />
          <path d="M8.5 7.5C9.5 6.7 10.7 6.2 12 6.2C15 6.2 17.4 8.2 18 11C19.5 11.3 20.5 12.6 20.5 14.2C20.5 15 20.2 15.8 19.7 16.4" />
          <path d="M5.8 10.8C4.4 11.4 3.5 12.7 3.5 14.3C3.5 16.1 5 17.5 6.8 17.5H15" />
        </svg>
      );
    case 'cloud_upload':
      return (
        <svg {...common}>
          <path d="M7 17.5H9" />
          <path d="M15 17.5H17.2C19 17.5 20.5 16 20.5 14.2C20.5 12.6 19.3 11.3 17.8 11C17.2 8.2 14.8 6.2 11.8 6.2C8.6 6.2 6 8.8 6 12C4.6 12.4 3.5 13.7 3.5 15.2C3.5 16.5 5.1 17.5 7 17.5Z" />
          <path d="M12 19V12.5" />
          <path d="M9.5 14.8L12 12.3L14.5 14.8" />
        </svg>
      );
    case 'download':
    case 'download_for_offline':
      return (
        <svg {...common}>
          <path d="M12 4.5V14.5" />
          <path d="M8.5 11L12 14.5L15.5 11" />
          <path d="M5.5 18.5H18.5" />
        </svg>
      );
    case 'upload_file':
      return (
        <svg {...common}>
          <path d="M7 4.5H14L18 8.5V18.5C18 19.3 17.3 20 16.5 20H7C6.2 20 5.5 19.3 5.5 18.5V6C5.5 5.2 6.2 4.5 7 4.5Z" />
          <path d="M12 16V10.5" />
          <path d="M9.5 13L12 10.5L14.5 13" />
        </svg>
      );
    case 'install_mobile':
      return (
        <svg {...common}>
          <rect x="7" y="3.8" width="10" height="16.4" rx="2" />
          <path d="M12 8.2V14.2" />
          <path d="M9.6 11.8L12 14.2L14.4 11.8" />
          <path d="M10.5 17.5H13.5" />
        </svg>
      );
    case 'explore':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="8.2" />
          <path d="M14.8 9.2L10.8 10.8L9.2 14.8L13.2 13.2L14.8 9.2Z" />
        </svg>
      );
    case 'bar_chart':
      return (
        <svg {...common}>
          <path d="M5 19H19" />
          <path d="M8 19V13" />
          <path d="M12 19V7" />
          <path d="M16 19V10.5" />
        </svg>
      );
    case 'show_chart':
      return (
        <svg {...common}>
          <path d="M4.5 16.5L9.5 11.5L13.2 14.8L19.5 7.5" />
          <path d="M16 7.5H19.5V11" />
        </svg>
      );
    case 'arrow_back':
      return (
        <svg {...common}>
          <path d="M19 12H5.5" />
          <path d="M10.5 7L5.5 12L10.5 17" />
        </svg>
      );
    case 'arrow_forward':
      return (
        <svg {...common}>
          <path d="M5 12H18.5" />
          <path d="M13.5 7L18.5 12L13.5 17" />
        </svg>
      );
    case 'expand_more':
      return (
        <svg {...common}>
          <path d="M6.5 9.5L12 15L17.5 9.5" />
        </svg>
      );
    case 'local_cafe':
      return (
        <svg {...common}>
          <path d="M5.5 9H15.5V13.8C15.5 16.2 13.5 18 11 18H10C7.5 18 5.5 16.2 5.5 13.8V9Z" />
          <path d="M15.5 10H17.5C18.6 10 19.5 10.9 19.5 12C19.5 13.1 18.6 14 17.5 14H15.5" />
          <path d="M4.5 20.5H16.5" />
          <path d="M8.5 5.2C8.5 6.2 9.2 6.6 9.2 7.3" />
          <path d="M12 4.8C12 5.8 12.7 6.2 12.7 7" />
        </svg>
      );
    case 'directions':
      return (
        <svg {...common}>
          <path d="M12 3.8L20.2 12L12 20.2L3.8 12L12 3.8Z" />
          <path d="M10 14.5V11.2H14.5" />
          <path d="M12.5 9.2L14.5 11.2L12.5 13.2" />
        </svg>
      );
    case 'shopping_bag':
      return (
        <svg {...common}>
          <path d="M6 8.5H18L19 19.5H5L6 8.5Z" />
          <path d="M9 8.5V7C9 5.3 10.3 4 12 4C13.7 4 15 5.3 15 7V8.5" />
        </svg>
      );
    case 'flight_takeoff':
      return (
        <svg {...common}>
          <path d="M3.8 19.5H20.2" />
          <path d="M4.5 13.8L8.2 12.5L13 7.2L15.8 6.5L13.5 11.2L17.8 9.8C18.8 9.5 19.8 10.2 19.6 11.1C19.5 11.7 19 12.2 18.2 12.5L6.5 16L4.5 13.8Z" />
        </svg>
      );
    case 'restaurant':
      return (
        <svg {...common}>
          <path d="M7.5 4.5V10.5C7.5 11.8 8.4 12.8 9.5 12.8C10.6 12.8 11.5 11.8 11.5 10.5V4.5" />
          <path d="M9.5 4.5V19.5" />
          <path d="M16.5 4.5V19.5" />
          <path d="M16.5 4.5C18 6 18.8 8 18.8 10.5H16.5" />
        </svg>
      );
    case 'medical_services':
      return (
        <svg {...common}>
          <rect x="4.5" y="7" width="15" height="12.5" rx="2.5" />
          <path d="M9 7V5.5C9 4.7 9.7 4 10.5 4H13.5C14.3 4 15 4.7 15 5.5V7" />
          <path d="M12 10.5V16" />
          <path d="M9.2 13.2H14.8" />
        </svg>
      );
    case 'work':
      return (
        <svg {...common}>
          <rect x="4.2" y="7.5" width="15.6" height="12" rx="2.2" />
          <path d="M9 7.5V5.8C9 5 9.7 4.3 10.5 4.3H13.5C14.3 4.3 15 5 15 5.8V7.5" />
          <path d="M4.2 12.2H19.8" />
        </svg>
      );
    case 'chat_bubble':
      return (
        <svg {...common}>
          <path d="M5 6.5C5 5.4 5.9 4.5 7 4.5H17C18.1 4.5 19 5.4 19 6.5V14C19 15.1 18.1 16 17 16H9.5L5.5 19.5V16H7C5.9 16 5 15.1 5 14V6.5Z" fill={filled ? 'currentColor' : 'none'} fillOpacity={filled ? 0.14 : 0} />
        </svg>
      );
    case 'hourglass_top':
      return (
        <svg {...common}>
          <path d="M7 4.5H17" />
          <path d="M7 19.5H17" />
          <path d="M8.2 4.5V7.5C8.2 9.2 10 10.7 12 12C14 10.7 15.8 9.2 15.8 7.5V4.5" />
          <path d="M8.2 19.5V16.5C8.2 14.8 10 13.3 12 12C14 13.3 15.8 14.8 15.8 16.5V19.5" />
        </svg>
      );
    case 'open_in_new':
      return (
        <svg {...common}>
          <path d="M14 5H19V10" />
          <path d="M10.5 13.5L19 5" />
          <path d="M19 13.5V17.5C19 18.6 18.1 19.5 17 19.5H6.5C5.4 19.5 4.5 18.6 4.5 17.5V7C4.5 5.9 5.4 5 6.5 5H10.5" />
        </svg>
      );
    default:
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="7" />
        </svg>
      );
  }
}
