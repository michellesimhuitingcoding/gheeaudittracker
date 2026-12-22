-- A joint Manager who declines to open a company's job for a period tells the Partner. Additive only: one new notification type.
ALTER TYPE "NotificationKind" ADD VALUE IF NOT EXISTS 'JOINT_MANAGER_DECLINED';
