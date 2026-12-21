export async function handleScheduled(
  controller: ScheduledController,
  _env: Env,
): Promise<void> {
  console.log("cron", controller.cron)
}
