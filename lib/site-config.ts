export type SocialLink = { label: string; href: string }

export const siteConfig = {
  name: 'Palash Verma',
  portfolio: 'https://palashverma.tech',
  description: "Process your transaction CSVs into a validated, deduplicated ledger. Inspect rejected rows, export clean data and test recovery from injected pipeline failures.",
  socials: [
    { label: 'Portfolio', href: 'https://palashverma.tech' },
    { label: 'LinkedIn', href: 'https://www.linkedin.com/in/palash-verma' },
    { label: 'GitHub', href: 'https://github.com/neil856' },
  ] as SocialLink[],
}
