package expo.modules.ongoingtimernotification

import android.app.Notification
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

private const val TAG_PREFIX = "ongoing-step-timer:"
private const val NOTIFICATION_ID = 1

/**
 * One ongoing notification per running Step Timer, with a system chronometer counting down to
 * the timer's end, so the time stays live while the app is in the background or killed. The
 * notification removes itself when the time is up (Android 8+); no foreground service is used.
 */
class OngoingTimerNotificationModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  private val manager: NotificationManager
    get() = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

  override fun definition() = ModuleDefinition {
    Name("OngoingTimerNotification")

    Function("show") { stepId: String, title: String, text: String, endsAt: Double, url: String, channelId: String ->
      show(stepId, title, text, endsAt.toLong(), url, channelId)
    }

    Function("hide") { stepId: String ->
      manager.cancel(TAG_PREFIX + stepId, NOTIFICATION_ID)
    }

    Function("hideAll") {
      manager.activeNotifications
        .filter { it.tag?.startsWith(TAG_PREFIX) == true }
        .forEach { manager.cancel(it.tag, it.id) }
    }
  }

  private fun show(stepId: String, title: String, text: String, endsAt: Long, url: String, channelId: String) {
    // Without notification permission (Android 13+) nothing is shown; timers keep working in the app.
    if (!manager.areNotificationsEnabled()) return
    val left = endsAt - System.currentTimeMillis()
    if (left <= 0) return

    val open = Intent(Intent.ACTION_VIEW, Uri.parse(url)).setPackage(context.packageName)
    val tap = PendingIntent.getActivity(
      context,
      stepId.hashCode(),
      open,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )

    val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      Notification.Builder(context, channelId).setTimeoutAfter(left)
    } else {
      @Suppress("DEPRECATION")
      Notification.Builder(context)
    }
    builder
      .setSmallIcon(R.drawable.ongoing_step_timer_icon)
      .setContentTitle(title)
      .setContentText(text)
      .setContentIntent(tap)
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .setShowWhen(true)
      .setWhen(endsAt)
      .setUsesChronometer(true)
      .setChronometerCountDown(true)

    manager.notify(TAG_PREFIX + stepId, NOTIFICATION_ID, builder.build())
  }
}
