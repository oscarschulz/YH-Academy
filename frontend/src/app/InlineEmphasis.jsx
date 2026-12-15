import { inlineEmphasisParts } from './presentationCopy.mjs'

export default function InlineEmphasis({ value }) {
  return inlineEmphasisParts(value).map((part, index) =>
    part.bold ? <strong key={index}>{part.text}</strong> : part.text
  )
}
