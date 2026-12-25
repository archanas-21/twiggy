import { RestaurantMenu } from '@/components/restaurant-menu';

export default async function RestaurantPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <RestaurantMenu id={id} />;
}
