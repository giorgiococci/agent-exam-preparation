import type { LessonBlock } from "../contracts.ts";

const inlineMarkup = /`([^`\n]+)`|\*\*([^*\n]+)\*\*|\*([^*\n]+)\*/g;

function Inline({ text }: { text: string }) {
  const parts = [];
  let end = 0;
  for (const match of text.matchAll(inlineMarkup)) {
    const [token, code, strong, emphasis] = match;
    const start = match.index;
    parts.push(text.slice(end, start));
    parts.push(code !== undefined ? <code key={start}>{code}</code>
      : strong !== undefined ? <strong key={start}>{strong}</strong>
        : <em key={start}>{emphasis}</em>);
    end = start + token.length;
  }
  parts.push(text.slice(end));
  return parts;
}

export function LessonBlocks({ blocks }: { blocks?: LessonBlock[] }) {
  return blocks?.map((block, index) => {
    switch (block.type) {
      case "paragraph":
        return <p key={index}><Inline text={block.text} /></p>;
      case "list":
        return <ul className="lesson-list" key={index}>
          {block.items.map((item, row) => <li key={row}><Inline text={item} /></li>)}
        </ul>;
      case "table":
        return <div className="lesson-table" role="region" aria-label={block.caption} tabIndex={0} key={index}>
          <table>
            <caption>{block.caption}</caption>
            <thead><tr>{block.columns.map((column, columnIndex) =>
              <th scope="col" key={columnIndex}><Inline text={column} /></th>)}</tr></thead>
            <tbody>{block.rows.map((row, rowIndex) => <tr key={rowIndex}>
              {row.map((cell, cellIndex) => <td key={cellIndex}><Inline text={cell} /></td>)}
            </tr>)}</tbody>
          </table>
        </div>;
    }
  });
}
