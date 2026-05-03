export type UserRole = 'admin' | 'marketer';
export type UserStatus = 'active' | 'locked' | 'pending';

export interface UserProfile {
  uid: string;
  email: string;
  displayName?: string;
  role: UserRole;
  status: UserStatus;
  assignedAreaId?: string;
  lastLocation?: {
    lat: number;
    lng: number;
    timestamp: string;
  };
  isInside?: boolean;
}

export interface LatLng {
  lat: number;
  lng: number;
}

export interface Area {
  id: string;
  name: string;
  polygon: LatLng[];
  assignedMarketerId?: string;
  branchWhatsApp?: string;
  branchName?: string;
}

export interface CheckIn {
  id: string;
  userId: string;
  timestamp: string;
  type: 'in' | 'out';
  location: LatLng;
}

export interface Order {
  id: string;
  customerName: string;
  type: string;
  location?: LatLng;
  createdAt: string;
  status: 'pending' | 'assigned' | 'completed';
  areaId?: string;
}

export interface AppNotification {
  id: string;
  userId: string;
  title: string;
  message: string;
  type: 'info' | 'warning' | 'alert';
  read: boolean;
  createdAt: string;
}

export interface ActivityLog {
  id: string;
  userId: string;
  userName?: string;
  type: 'login' | 'logout' | 'violation' | 'clock-in' | 'clock-out' | 'movement' | 'order';
  timestamp: string;
  metadata?: {
    location?: LatLng;
    areaId?: string;
    areaName?: string;
    orderId?: string;
    details?: string;
  };
}
