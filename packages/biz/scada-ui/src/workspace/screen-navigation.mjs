export async function openDrawingScreen(views, screenKey, changeEditor, missing) {
  const target = views.find((view) => view.id === screenKey || view.assetId === screenKey)
  if (!target) {
    missing(screenKey)
    return false
  }
  await changeEditor(target.id, 'run')
  return true
}
