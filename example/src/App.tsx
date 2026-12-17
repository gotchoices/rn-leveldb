import * as React from 'react';
import { StyleSheet, View, Text } from 'react-native';
import {
  benchmarkAsyncStorage,
  benchmarkLeveldb,
  type BenchmarkResults,
  BenchmarkResultsView,
} from './benchmark';
import { leveldbExample, leveldbTests } from './example';
import { runRnLeveldbSmokeTests } from './rnleveldb-smoke-tests';

interface BenchmarkState {
  leveldb?: BenchmarkResults;
  leveldbExample?: boolean;
  leveldbTests: string[];
  smokeTests: string[];
  asyncStorage?: BenchmarkResults;
  error?: string;
}

export default class App extends React.Component<{}, BenchmarkState> {
  state: BenchmarkState = { leveldbTests: [], smokeTests: [] };

  componentDidMount() {
    try {
      this.setState({
        leveldb: benchmarkLeveldb(),
        leveldbExample: leveldbExample(),
        leveldbTests: leveldbTests(),
        smokeTests: runRnLeveldbSmokeTests(),
      });

      benchmarkAsyncStorage().then((res) =>
        this.setState({ asyncStorage: res })
      );
    } catch (e) {
      console.error('Error running benchmark:', e);
    }
  }

  render() {
    return (
      <View style={styles.container}>
        <Text>
          Example validity:{' '}
          {this.state.leveldbExample == undefined
            ? ''
            : this.state.leveldbExample
            ? 'passed'
            : 'failed'}
        </Text>
        {this.state.leveldb && (
          <BenchmarkResultsView title="LevelDB" {...this.state.leveldb} />
        )}
        {this.state.leveldbTests &&
          this.state.leveldbTests.map((msg, idx) => (
            <Text key={idx}>Test: {msg}</Text>
          ))}
        {this.state.smokeTests &&
          this.state.smokeTests.map((msg, idx) => (
            <Text key={`smoke-${idx}`}>Smoke: {msg}</Text>
          ))}
        {this.state.asyncStorage && (
          <BenchmarkResultsView
            title="AsyncStorage"
            {...this.state.asyncStorage}
          />
        )}
        {this.state.error && <Text>ERROR RUNNING: {this.state.error}</Text>}
      </View>
    );
  }
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
  },
});
