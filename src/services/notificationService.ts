
/**
 * Utility for handling browser push notifications.
 * This handles requesting permissions and sending notifications.
 */

export class NotificationService {
  /**
   * Request permission for notifications.
   * Should be called after user interaction ideally.
   */
  static async requestPermission(): Promise<boolean> {
    if (!('Notification' in window)) {
      console.warn('This browser does not support desktop notifications');
      return false;
    }

    if (Notification.permission === 'granted') {
      return true;
    }

    if (Notification.permission !== 'denied') {
      const permission = await Notification.requestPermission();
      return permission === 'granted';
    }

    return false;
  }

  /**
   * Send a local browser notification.
   * Works while the tab is open (foreground or background).
   */
  static sendNotification(title: string, options?: NotificationOptions) {
    if (!('Notification' in window)) return;
    
    if (Notification.permission === 'granted') {
      // Use standard browser notification
      try {
        const n = new Notification(title, {
          icon: '/favicon.ico',
          badge: '/favicon.ico',
          ...options,
        });
        
        n.onclick = (e) => {
          e.preventDefault();
          window.focus();
          n.close();
        };
      } catch (err) {
        // Fallback or silent fail (some mobile browsers don't support new Notification())
        console.error('Error sending local notification:', err);
        
        // If service worker is available, we could use that
        if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
          navigator.serviceWorker.ready.then(registration => {
            registration.showNotification(title, options);
          });
        }
      }
    }
  }

  /**
   * Check if we can/should send a notification
   */
  static canNotify(): boolean {
    return 'Notification' in window && Notification.permission === 'granted';
  }
}
