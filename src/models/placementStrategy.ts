type Point = { x: number; y: number }
type PlacementItem = Point | (Point & { width: number; height: number })
type PlacementStrategy = (context: { anchor: Point; centerOffset: Point }) => Point

export const placeAtCenter: PlacementStrategy = ({ centerOffset }) => ({
  x: 0 - centerOffset.x,
  y: 0 - centerOffset.y,
})

export const placeBesideParent: PlacementStrategy = ({ anchor, centerOffset }) => ({
  x: anchor.x + 160,
  y: anchor.y - centerOffset.y,
})

export function getPlacement(item: PlacementItem, anchor: Point, strategy: PlacementStrategy) {
  const centerOffset = 'width' in item
    ? { x: item.width / 2, y: item.height / 2 }
    : { x: 0, y: 0 }
  return strategy({ anchor, centerOffset })
}
