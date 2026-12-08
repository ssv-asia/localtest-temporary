# iOS Daily Note check-in and task notification verification

The parity source version previously had no individual recurring Daily Note reminder. Simple Chat Settings now has an iOS-only control to choose a local hour/minute, explicitly save and enable, update, or turn off. The notification exposes no note text or account identifier. Its tap opens today's device note after the app lock and onboarding are resolved; it does not run AI or a scheduled task.

The installed Expo SDK 54's DailyTriggerRecord maps to UNCalendarNotificationTrigger(repeats: true). iOS schedules and presents this local request, not a foreground poll. A constant identifier replaces the old time without duplicate requests. Per-device Locked, Focus, Scheduled Summary and notification sound/banner settings can affect presentation; a scheduled notification is not a receipt of delivery. The app cannot use a local reminder to guarantee that JavaScript or a cloud task executes when suspended or force quit. Cloud task results are a separate visible remote push through Expo/APNs, dependent on a registered token recorded with the job, provider receipts and device settings. A chat appearing upon foreground sync proves neither APNs submission nor device delivery.

Apple developer references:
- https://developer.apple.com/documentation/UserNotifications/scheduling-a-notification-locally-from-your-app
- https://developer.apple.com/documentation/usernotifications/unnotificationrequest/identifier
- https://docs.expo.dev/versions/v54.0.0/sdk/notifications/

Physical acceptance on a disposable signed-in account: check fresh launch makes no permission request; choose a time two minutes ahead; handle Allow and Don't Allow; test on foreground, locked, backgrounded in app switcher, swiped closed and after relaunch. Confirm banner vs Notification Center under Focus, tap opens today's note after unlock, edit time without duplicate, switch off and confirm no future reminders. Repeat separately for an actual remote scheduled task with a healthy APNs registration and inspect Gateway/Expo receipts on failure. Test time zone changes, reboot and a duplicate notification tap. No physical run or release has been performed.

### iPhone app alert switch

Turning **Expert AI alerts** off clears this app's queued task due alarms, Helpful Tips, and the Daily Note check-in without cancelling tasks or resetting the chosen check-in time or tips preference. Turning it back on restores eligible future due alarms and opted-in extras with granted OS permission. Launch and resume only reconcile; they never show a permission prompt.

The switch also suppresses foreground alerts and prevents new push-token attachment. It cannot revoke the token already captured by a previously scheduled Gateway job. iPhone Settings can silence those notifications on the device; Gateway installation-level disable and a send-time check would be required to stop them at the source. Verify both paths on a physical iPhone before claiming delivery or revocation. Job completion remains visible in Planner and saved chat.
