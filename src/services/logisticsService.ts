import { LatLng } from '../types';

/**
 * Calculates straight-line distance between two points using Haversine formula.
 * @returns distance in kilometers
 */
export function calculateDistance(p1: LatLng, p2: LatLng): number {
  const R = 6371; // Earth's radius in km
  const dLat = (p2.lat - p1.lat) * Math.PI / 180;
  const dLon = (p2.lng - p1.lng) * Math.PI / 180;
  const a = 
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(p1.lat * Math.PI / 180) * Math.cos(p2.lat * Math.PI / 180) * 
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

/**
 * Calculates ETA based on distance and average speed.
 * @param distanceKm Distance in kilometers
 * @param averageSpeedKmh Average speed in km/h (default 20 for urban/bike)
 * @returns ETA in minutes
 */
export function calculateETA(distanceKm: number, averageSpeedKmh: number = 20): number {
  if (distanceKm <= 0) return 0;
  const timeHours = distanceKm / averageSpeedKmh;
  return Math.max(1, Math.round(timeHours * 60));
}
