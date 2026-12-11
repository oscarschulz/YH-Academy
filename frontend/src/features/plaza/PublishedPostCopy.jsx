export default function PublishedPostCopy({ item, bodyClass }) {
  return <>
    {item.title && <h3 dir="auto">{item.title}</h3>}
    <p className={bodyClass} dir="auto">{item.text || 'No signal details provided.'}</p>
  </>
}
