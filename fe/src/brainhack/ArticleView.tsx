import { Text, View } from 'react-native';
import { useTheme } from '@/src/theme/ThemeProvider';
import { RichContent, type MediaMap } from '@/src/rich';

export type ArticleFields = { category: string; title: string; intro?: string; body: string; takeaway?: string; author_line?: string; content_format?: string };

/**
 * The one designed layout every Brain Hack article uses (CR-004 section 23): a coloured header band with the category,
 * title and intro, the message, an optional Key takeaway box and an optional author line. The teacher only types the
 * text; fonts, colours and spacing come from here, so every article looks the same. Empty optional parts leave no gap.
 */
export function ArticleView({ a, media }: { a: ArticleFields; media?: MediaMap }) {
  const { color, type, space, radius } = useTheme();
  return (
    <View style={{ gap: space.md }}>
      <View style={{ backgroundColor: color('accent/default'), borderRadius: radius.lg, padding: space.md, gap: 4 }}>
        <Text style={[type['type/overline'], { color: color('accent/on-accent'), opacity: 0.85 }]}>{(a.category || 'Brain Hack').toUpperCase()}</Text>
        <Text accessibilityRole="header" style={[type['type/h1'], { color: color('accent/on-accent') }]}>{a.title || 'Title'}</Text>
        {a.intro?.trim() ? <Text style={[type['type/body-m'], { color: color('accent/on-accent'), opacity: 0.9 }]}>{a.intro.trim()}</Text> : null}
      </View>
      {a.body.trim() ? <RichContent value={a.body} format={a.content_format ?? 'rich_v1'} media={media} variant="stem" /> : null}
      {a.takeaway?.trim() ? (
        <View style={{ flexDirection: 'row', backgroundColor: color('accent/tint'), borderRadius: radius.md, overflow: 'hidden' }}>
          <View style={{ width: 4, backgroundColor: color('accent/default') }} />
          <View style={{ padding: space.sm, flex: 1, gap: 2 }}>
            <Text style={[type['type/body-m-medium'], { color: color('text/primary') }]}>Key takeaway</Text>
            <Text style={[type['type/body-m'], { color: color('text/primary') }]}>{a.takeaway.trim()}</Text>
          </View>
        </View>
      ) : null}
      {a.author_line?.trim() ? <Text style={[type['type/caption'], { color: color('text/tertiary') }]}>{a.author_line.trim()}</Text> : null}
    </View>
  );
}
