import type { MDXComponents } from 'mdx/types';
import { Callout } from 'fumadocs-ui/components/callout';
import { Card, Cards } from 'fumadocs-ui/components/card';
import { Step, Steps } from 'fumadocs-ui/components/steps';
import { Tab as FumadocsTab, Tabs, type TabProps } from 'fumadocs-ui/components/tabs';
import defaults from 'fumadocs-ui/mdx';
import { AppCompat } from '@/components/app-compat';
import { AppSetupPicker } from '@/components/app-setup-picker';
import { CodingAgentSteps } from '@/components/coding-agent-steps';
import { DeployPaths } from '@/components/deploy-paths';
import { SetAddressButton } from '@/components/set-address-control';
import { SetupPicker } from '@/components/setup-picker';
import { SetupPrompt } from '@/components/setup-prompt';
import { MdxCode, MdxPre } from '@/lib/mdx-address';

function Tab(props: TabProps) {
  return <FumadocsTab {...props} forceMount />;
}

export function useMDXComponents(overrides?: MDXComponents): MDXComponents {
  return { ...defaults, code: MdxCode, pre: MdxPre, Tabs, Tab, Steps, Step, Callout, Cards, Card, AppCompat, AppSetupPicker, CodingAgentSteps, DeployPaths, SetAddressButton, SetupPicker, SetupPrompt, ...overrides };
}
