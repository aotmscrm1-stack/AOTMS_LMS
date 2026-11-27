import React, { createContext, useContext, useEffect, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import { useAuth } from './useAuth';
import { API_URL } from '@/lib/api';

// Determine the base URL for the socket connection
const getSocketUrl = () => {
  if (API_URL.startsWith('http')) {
    return API_URL.replace(/\/api\/?$/, '').replace(/\/+$/, '');
  }
  return typeof window !== 'undefined' ? window.location.origin : 'http://localhost:5000';
};

interface AppNotification {
  id: string;
  title: string;
  message: string;
  type: 'info' | 'success' | 'warning' | 'error';
  timestamp: string;
}

interface SocketContextType {
  socket: Socket | null;
  isConnected: boolean;
  notifications: AppNotification[];
  clearNotifications: () => void;
}

const SocketContext = createContext<SocketContextType>({
  socket: null,
  isConnected: false,
  notifications: [],
  clearNotifications: () => {},
});

export const useSocket = () => useContext(SocketContext);

export const SocketProvider = ({ children }: { children: React.ReactNode }) => {
  const { user, session } = useAuth();
  const token = session?.access_token;

  const [socket, setSocket] = useState<Socket | null>(null);
  const [isConnected, setIsConnected] = useState(false);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);

  useEffect(() => {
    // 1. Requirement check: User must be logged in
    if (!user || !token) {
      if (socket) {
        console.log('[Socket] Disconnecting (User logged out)');
        socket.disconnect();
        setSocket(null);
        setIsConnected(false);
      }
      return;
    }

    // 2. Prevent duplicate connection if already connected/connecting with same token
    if (socket?.connected) {
        return;
    }

    // 3. Initialize Socket
    const socketUrl = getSocketUrl();
    if (!socketUrl) {
       console.warn('[Socket] No socket URL determined. Skipping connection.');
       return;
    }

    console.log(`[Socket] Connecting to ${socketUrl}...`);

    const isLocal = typeof window !== 'undefined' && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');

    try {
      const newSocket = io(socketUrl, {
        path: '/socket.io/',
        auth: { token },
        transports: isLocal ? ['websocket', 'polling'] : ['polling'],
        reconnection: true,
        reconnectionAttempts: 5,
        reconnectionDelay: 2000,
        timeout: 10000,
      });

      // 4. Event Listeners
      newSocket.on('connect', () => {
        console.log('[Socket] Connected:', newSocket.id);
        setIsConnected(true);
        newSocket.emit('authenticate', user.id); 
      });

      newSocket.on('notification', (notif: AppNotification) => {
          setNotifications(prev => [notif, ...prev]);
      });

      newSocket.on('disconnect', (reason) => {
        console.log('[Socket] Disconnected:', reason);
        setIsConnected(false);
      });

      newSocket.on('connect_error', (err) => {
        // Suppress expected polling/reconnection errors during network hiccups
        if (err.message === 'xhr poll error' || err.message === 'websocket error') return; 
        console.warn('[Socket] Connection status:', err.message);
        setIsConnected(false);
      });

      setSocket(newSocket);

      // 5. Cleanup on unmount or dependency change
      return () => {
        console.log('[Socket] Cleaning up...');
        newSocket.off('connect');
        newSocket.off('disconnect');
        newSocket.off('connect_error');
        newSocket.off('notification');
        newSocket.disconnect();
      };
    } catch (error) {
       console.error('[Socket] Failed to initialize socket:', error);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, token]); 

  const clearNotifications = () => {
      setNotifications([]);
  };

  // Use React.createElement to avoid JSX syntax in a .ts file
  return React.createElement(
    SocketContext.Provider,
    { value: { socket, isConnected, notifications, clearNotifications } },
    children
  );
};
