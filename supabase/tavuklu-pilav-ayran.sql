-- Add "Tavuklu Pilav + Ayran" campaign item under yemekler
insert into menu_items (
  id,
  category_id,
  name_tr,
  name_en,
  description_tr,
  description_en,
  price,
  portion,
  image,
  image_position,
  featured,
  available,
  todays_special,
  aliases,
  sizes,
  extras,
  sort_order
)
values (
  'tavuklu-pilav-ayran',
  'yemekler',
  'Tavuklu Pilav + Ayran',
  'Chicken Rice Pilaf + Ayran',
  'Taze sıcak tavuklu pilav ve soğuk ayran kampanyası.',
  'Warm chicken rice pilaf served with chilled ayran.',
  150,
  'Menü',
  '/menu/items/pilav.jpg',
  '',
  false,
  true,
  false,
  array['tavuklu pilav ayran', 'tavuklu pilav kampanya', 'ayranli kampanya', 'chicken rice ayran'],
  '[]'::jsonb,
  '[]'::jsonb,
  50
)
on conflict (id) do nothing;
