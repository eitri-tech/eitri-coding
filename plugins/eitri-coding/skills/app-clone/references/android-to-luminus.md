# Android / React Native → Luminus

How to translate what `SOURCES.md`, `layouts/*.json`, `rn/styles.json` and the jadx sources declare into an Eitri
view. Units first, then containers, components, values. `eitri-luminus` and `eitri-specialist` rules still hold:
no raw HTML tags, sizing as props, Tailwind/DaisyUI in `className`.

## Units

The device was normalized to 375 dp (`device.md`), the Eitri render is 375 px: **1 dp = 1 sp = 1 RN unit = 1 px.**

| Source | Luminus |
|---|---|
| `16dp`, `16sp`, RN `16` | `16px` → `p-4` when it is on the Tailwind scale (4 px steps), else `p-[18px]` |
| `match_parent` / RN `width: '100%'` / `alignSelf: 'stretch'` | `width="100%"` (prop) or `w-full` / `self-stretch` |
| `wrap_content` | nothing (auto) |
| `0dp` + `layout_weight="1"` / RN `flex: 1` | `flex-1` |
| `letterSpacing="0.05"` (em) | `tracking-[0.05em]` |
| `lineSpacingExtra="4sp"` | `leading-[<fontSize*1.2+4>px]` |
| Compose `Dp.m…(16f)`, `TextUnitKt.getSp(14)` | 16 px, 14 px |
| Color `#AARRGGBB` (Android) | `#RRGGBB` + alpha: `#80E30613` → `bg-[#E30613]/50` |
| Compose `Color(4293919239L)` | ARGB long → hex: `0xFFE30613` → `#E30613` |

Never round a declared value to the nearest Tailwind step: `14sp` is `text-[14px]`, not `text-sm`, unless the
project's theme defines `text-sm` as 14 px (it usually does: `text-sm` = 14 px, `text-base` = 16 px,
`text-xs` = 12 px, `text-lg` = 18 px — those are exact).

## Containers

| Android / RN | Luminus |
|---|---|
| `LinearLayout` vertical / RN `View` (column is RN's default) | `<View className="flex flex-col">` |
| `LinearLayout` horizontal / RN `flexDirection: 'row'` | `<View className="flex flex-row">` (row is View's default) |
| `FrameLayout`, `CoordinatorLayout` | `<View className="relative">`, children that overlap get `absolute inset-…` |
| `ConstraintLayout` | flex rows and columns that give the same boxes as on the capture; `--constraints` in `css` tells which child anchors to which. Absolute positioning only for real overlaps (a badge on an image) |
| `RelativeLayout` | same as ConstraintLayout |
| `ScrollView` / `NestedScrollView` / RN `ScrollView` | the `Page` itself scrolls: no wrapper |
| `HorizontalScrollView` / RN horizontal `ScrollView` / `FlatList horizontal` | `<View className="flex flex-row overflow-x-auto gap-…">` or `Carousel` |
| `RecyclerView` / RN `FlatList` / `SectionList` / Compose `LazyColumn` | `.map()` over the data into a component made from the item layout (`item_product.xml` → `ProductCard`) |
| `RecyclerView` with `GridLayoutManager(2)` / `numColumns={2}` / `LazyVerticalGrid` | `<View className="grid grid-cols-2 gap-…">` |
| `ViewPager2` / RN carousel / Compose `HorizontalPager` | `Carousel` or `Swiper` |
| `CardView` / `MaterialCardView` | `<View className="rounded-[r] bg-… shadow-…">` (or `Card` when the project uses it) |
| `<include layout="x">` / `<merge>` | a component, reused wherever the layout is included |
| `ViewStub`, `visibility="gone"` | rendered conditionally |
| RN `SafeAreaView` | nothing: Eitri handles the safe area |

## Components

| Android / Material / RN | Luminus |
|---|---|
| `TextView` / `MaterialTextView` / RN `Text` / Compose `Text` | `Text` |
| `ImageView` / `ShapeableImageView` / RN `Image` / `FastImage` | `Image` (`object-cover` for `centerCrop` / `resizeMode: 'cover'`, `object-contain` for `fitCenter` / `contain`) |
| `ImageView` with a vector `--src: icons/x.svg` | the project's icon component fed with that SVG; tint (`--tint` / RN `tintColor`) becomes its color |
| `Button` / `MaterialButton` / RN `TouchableOpacity`/`Pressable` with a label | `Button` with the declared background, radius, height, text style (`btn` + overrides) |
| `MaterialButton` `style=…OutlinedButton` | `Button className="btn-outline …"` |
| Any tappable container (`clickable="true"`, RN `TouchableOpacity` around a block) | `<View onClick>` |
| `EditText` / `TextInputLayout` / RN `TextInput` | `TextInput` inside `FormControl` (label from `hint`); remember `!h-[…]` on height/border (`eitri-luminus` pitfalls) |
| `CheckBox` / `SwitchMaterial` / RN `Switch` | `Checkbox` / `Toggle` |
| `RadioGroup` + `RadioButton` | `Radio` |
| `Spinner` / exposed dropdown menu | `Select` |
| `ChipGroup` + `Chip` (sizes, filters) | a row of `View onClick` pills with the chip's stroke/radius |
| `RatingBar` | `Rating` |
| `ProgressBar` circular / RN `ActivityIndicator` | `Loading` |
| `ProgressBar` horizontal / `LinearProgressIndicator` | `Progress` |
| Shimmer layouts (`shimmer_*`) | `Skeleton` |
| `TabLayout` | `Tab` |
| `BottomNavigationView` / RN `createBottomTabNavigator` | **not a view**: the native Eitri bottom bar, from `bottom-nav/bar.json` + `menus.json` (create-app's bottom-bar step) |
| `Toolbar` / `MaterialToolbar` / RN stack header | the project's header component, with the toolbar layout's values; menu actions from `menus.json` |
| `BottomSheetDialogFragment` / RN modal | `Modal` |
| `Snackbar` / `Toast` | `Toast` |
| `Divider` / a 1 dp `View` with a background | `Divider` (or `View` `h-px bg-…`) |
| `WebView` | site-clone on its URL; `Webview` only if the app embeds third-party content that must stay a web page |
| `VideoView` / ExoPlayer `PlayerView` | `Video` (inline-play pitfall in `eitri-luminus`) |
| `LottieAnimationView` / RN `LottieView` | `Lottie` with the JSON from `decoded/res/raw` or `decoded/assets` |
| Countdown timer views | `Countdown` |

## Values

| `css` key in `layouts/*.json` / RN style | Tailwind |
|---|---|
| `padding: 16px`, `padding-left: 12px` / `paddingHorizontal: 12` | `p-4`, `pl-3` / `px-3` |
| `margin…` / RN `margin…` | `m…`; between siblings prefer the parent's `gap-…` when all margins are equal |
| `gap` (RN) | `gap-…` |
| `font-size: 14px` | `text-[14px]` (or the exact theme step) |
| `font-weight: 700` / `textStyle="bold"` / `fontWeight: '700'` | `font-bold` (500 `font-medium`, 600 `font-semibold`) |
| `font-family: <name>` | the project's font class for that family (the font comes from `fonts/` or `tokens.json` → Google font) |
| `text-transform: uppercase` (`textAllCaps`) | `uppercase` — Material buttons are all caps by default unless the theme turns it off: check `tokens.json` → theme `textAllCaps` |
| `-webkit-line-clamp: 2` + ellipsis (`maxLines`) | `line-clamp-2` |
| `color: #1A1A1A` | a theme color when used more than once (`text-base-content`, `text-primary`), else `text-[#1A1A1A]` |
| `background-color` | same: theme color first (`bg-primary`, `bg-base-200`) |
| `border-radius: 8px` / `cardCornerRadius` / `borderRadius: 8` | `rounded-lg` (8 px) or `rounded-[10px]`; `9999px` (oval shape) → `rounded-full` |
| `border: 1px solid #DDD` (shape stroke) / `borderWidth`+`borderColor` | `border border-[#DDD]` |
| `background-image: linear-gradient(…)` (gradient shape) | `bg-gradient-to-…` with `from-`/`to-`, or an arbitrary `bg-[linear-gradient(…)]` |
| `box-shadow: elevation 2` / `cardElevation="4dp"` / RN `elevation: 4` | `shadow-sm` (1–2), `shadow` (3–4), `shadow-md` (6–8), `shadow-lg` (12+); RN iOS `shadowColor/Opacity/Radius/Offset` → `shadow-[0_<y>px_<radius>px_rgba(…)]` |
| `opacity` (`alpha`) | `opacity-…` |
| `aspect-ratio: 16 / 9` (`DimensionRatio`) / RN `aspectRatio` | `aspect-[16/9]` |
| `object-fit` (`scaleType`) | `object-cover` / `object-contain` |
| `align-items` / `justify-content` (`gravity`) / RN `alignItems` / `justifyContent` | `items-…` / `justify-…` |
| `align-self` (`layout_gravity`) | `self-…` |
| `position: absolute; top…` (RN) | `absolute top-[…]` |

## Theme first

Before the first screen, make the app's palette the project's theme (`eitri-specialist` → Theme; create-app does it
in the Console theme):

- `tokens.json` → `theme`: `colorPrimary` → `primary`, `colorSecondary`/`colorAccent` → `secondary`/`accent`,
  `android:colorBackground`/`colorSurface` → `base-100`, `colorOnSurface`/`textColorPrimary` → `base-content`,
  `colorError` → `error`. Compose: the `lightColorScheme(...)` arguments. RN: the app's theme object (search the
  bundle for the name the styles reference: `theme.primary`, `colors.brand`).
- Any other color used by 3+ views → a named theme color. One-offs stay arbitrary values.
- Fonts: every family in `tokens.json` → `fonts` with its weights; a downloadable font (`font_certs`, provider
  query) names the Google font.
- Night colors (`colors` night variants) only if the Eitri app supports dark mode.

## Worked example (views)

`SOURCES.md` says the product title is `layout:item_product.xml:24 #product_name` with
`css: { font-size: 14px, color: #333333, -webkit-line-clamp: 2, font-family: montserrat_medium, font-weight: 500 }`,
and the card is `#product_card` with `{ background-color: #FFFFFF, border-radius: 8px, box-shadow: elevation 2,
padding: 8px }`:

```jsx
<View onClick={() => openProduct(product)} className="flex flex-col rounded-lg bg-base-100 shadow-sm p-2">
    <Image src={product.image} width="100%" className="aspect-[3/4] object-cover rounded-md" />
    <Text className="text-[14px] font-medium text-[#333333] line-clamp-2 mt-2">{product.name}</Text>
</View>
```

The image's ratio came from `layout_constraintDimensionRatio="3:4"`; `rounded-md` from the inner
`ShapeableImageView`'s `cornerSize`. Nothing was measured on the screenshot.
