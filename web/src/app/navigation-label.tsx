import { useLayoutEffect, useRef } from "react"

export function NavigationLabel({ children, className }: { children: string; className: string }) {
  const ref = useRef<HTMLSpanElement>(null)

  useLayoutEffect(() => {
    const label = ref.current!
    const tab = label.closest("a, button")!
    const text = document.createRange()
    function fit() {
      label.removeAttribute("data-compact")
      text.selectNodeContents(label)
      label.toggleAttribute("data-compact", text.getBoundingClientRect().width > label.getBoundingClientRect().width)
    }
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(tab)
    document.fonts.addEventListener("loadingdone", fit)
    return () => {
      observer.disconnect()
      document.fonts.removeEventListener("loadingdone", fit)
    }
  }, [children])

  return <span ref={ref} className={`truncate data-compact:text-nav-label-compact ${className}`}>{children}</span>
}
