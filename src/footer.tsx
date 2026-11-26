import { Box, Text } from 'ink';
import { daemonColor, daemonLabel, type DaemonInfo } from './daemon.js';

/**
 * The help line, with the daemon status on the right. Always one row: the help truncates first,
 * and the status truncates only once the help is gone.
 */
export function Footer({ help, daemon }: { help: string; daemon: DaemonInfo | undefined }) {
    return (
        // One column of padding on each side lines the text up with the inside of the table's borders.
        <Box paddingX={1}>
            {/* A huge shrink factor makes Yoga take the missing width from the help before the status. */}
            <Box flexGrow={1} flexShrink={1_000_000}>
                <Text dimColor wrap="truncate">
                    {help}
                </Text>
            </Box>
            {daemon && (
                <Box flexShrink={1} marginLeft={2}>
                    <Text wrap="truncate">
                        <Text dimColor>Project: </Text>
                        {daemon.project}
                        <Text dimColor>{'  '}Daemon: </Text>
                        <Text color={daemonColor(daemon.state)}>●</Text> {daemonLabel(daemon.state)}
                    </Text>
                </Box>
            )}
        </Box>
    );
}
