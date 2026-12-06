'use client';

import { useEffect } from 'react';
import { realtimeUrl } from '../../transport-config';
import { io } from 'socket.io-client';

export type RealtimeNotification = {
  id?: string;
  severity: 'INFO' | 'WARNING' | 'HIGH' | 'CRITICAL';
  title: string;
  message: string;
  type: string;
  metadata?: { requestId?: unknown } | null;
  createdAt?: string;
  readAt?: string | null;
};

export function useRealtimeNotifications(
  enabled: boolean,
  onNotification: (notification: RealtimeNotification) => void,
  onReconnect: () => void,
) {
  useEffect(() => {
    if (!enabled) return;
    const socket = io(realtimeUrl(process.env.NEXT_PUBLIC_REALTIME_URL, process.env.NODE_ENV === 'production', window.location.origin, process.env.NEXT_PUBLIC_PILOT_LOCAL === 'synthetic-local-only'), {
      path: '/socket.io',
      withCredentials: true,
      transports: ['websocket'],
      autoConnect: true,
      reconnection: true,
      reconnectionAttempts: 8,
      reconnectionDelay: 800,
    });

    socket.on('notification', onNotification);
    socket.on('connect', onReconnect);

    return () => {
      socket.off('notification', onNotification);
      socket.disconnect();
    };
  }, [enabled, onNotification, onReconnect]);
}
