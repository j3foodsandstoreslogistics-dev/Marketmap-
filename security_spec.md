# Security Specification: MarketMap Pro

## Data Invariants
1. A **User** profile must have a valid `role` ('admin' or 'marketer') and `status`.
2. Only an **Admin** can assign a `marketer` to an `Area`.
3. A **Marketer** can only place orders if they are within their `assignedAreaId` (enforced via client logic, but monitored by `isInside` flag in user profile).
4. **CheckIn** records are immutable once created.
5. **Areas** define the geofence polygons and are only manageable by Admins.

## The "Dirty Dozen" Payloads (Denial Tests)
1. **Unauthorized Role Escalation:** Marketer trying to set their own profile role to 'admin'.
2. **Orphaned Area:** Creating an area without a valid polygon.
3. **Identity Spoofing:** Marketer creating a check-in for another user ID.
4. **Timestamp Manipulation:** Manually setting `timestamp` in check-in instead of using `request.time`.
5. **Shadow Field Injection:** Adding `isVerified: true` to a user profile update.
6. **Polygon Poisoning:** Submitting a polygon with 10,000 points to trigger resource exhaustion.
7. **Wholesale Area Deletion:** Marketer attempting to delete an area.
8. **Private Data Leak:** Anonymous user attempting to read any user profile.
9. **Status Manipulation:** Marketer setting their own status to 'active' if locked.
10. **ID Poisoning:** Using a 2KB string as a document ID for an area.
11. **PII Access:** Marketer attempting to read another marketer's WhatsApp number (actually admin needs this, but we'll isolate it).
12. **Cross-Tenant Access:** (N/A for this single-instance app, but generally important).
