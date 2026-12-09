# Security Specification for Church Management System

## 1. Data Invariants
- Admin identity is protected: Only an existing Admin can grant admin status or alter user roles.
- The bootstrapped admin email is `marcogamil404@gmail.com`.
- A user cannot assign themselves the 'admin' role or modify their own role.
- Attendance records cannot be deleted by non-admins.
- Deletion of stages and classes is restricted to Admins.
- Unauthenticated access is completely forbidden (Zero-Trust default deny).

## 2. The "Dirty Dozen" Payloads (Threat Matrix)
1. **Self-Escalation**: Unauthenticated or non-admin user attempts to create a document in `/admins/{uid}`.
2. **Role Tampering**: Non-admin updates their own `role` field from `'servant'` to `'admin'` in `/users/{userId}`.
3. **Ghost Inactive Login**: Inactive servant (`isActive == false`) attempts to write attendance or student records.
4. **Attendance Deletion**: A servant attempts to delete an attendance record in `/attendance_records/{id}`.
5. **Class Deletion**: A servant attempts to delete a classroom in `/classes/{id}`.
6. **Stage Creation**: Non-admin attempts to create a new stage in `/stages/{id}`.
7. **PII Hijacking**: Non-authenticated user attempts to read `/students` collection.
8. **Malicious Giant Payload**: An attacker injects a 500KB string into the `fullName` or `notes` field.
9. **Invalid ID Format**: An attacker attempts to write to a document with an ID exceeding 128 characters or with special characters.
10. **Duplicate Sheet Overwrite**: Unauthorized user attempts to overwrite another servant's record without being an assigned servant or admin.
11. **Student Deletion**: A non-admin servant attempts to delete student records.
12. **Bypass Catch-all**: Accessing arbitrary undeclared collections (e.g. `/secret_church_finances`).
13. **Join Request Status Escalation**: Unauthenticated applicant attempts to create a join request with `status: 'approved'` or inject `approvedUserId`/`reviewedBy`.
14. **Join Request PII Enumeration**: Unauthenticated user or non-admin servant attempts `get` or `list` on `/servant_join_requests`.
15. **Join Request Self-Approval / Mutation**: Non-admin user attempts `update` or `delete` on `/servant_join_requests/{requestId}` or attempts to forge `createdAt != request.time`.
