// SPDX-License-Identifier: MIT
pragma solidity 0.8.27;

interface IToken {
    function balanceOf(address owner) external view returns (uint256);
    function approve(address spender, uint256 amount) external returns (bool);
    function transfer(address to, uint256 amount) external returns (bool);
}

interface IAssociation {
    function associate() external returns (int64);
}

interface IRouter {
    function swapExactTokensForTokens(
        uint256 amount,
        uint256 minOut,
        address[] calldata path,
        address to,
        uint256 deadline
    ) external;
    function getAmountsOut(uint256 amount, address[] calldata path) external view returns (uint256[] memory);
}

contract StrategyVault {
    error Unauthorized();
    error Inactive();
    error InvalidOrder();
    error TokenFailure();
    error Busy();

    address public immutable operator;
    address public immutable executor;
    address public immutable treasury;
    address public immutable guardian;
    IToken public immutable tokenA;
    IToken public immutable tokenB;
    IRouter public immutable router;
    uint256 public immutable capA;
    uint256 public immutable capB;
    uint256 public nonce;
    bool public paused;
    bool public retired;
    bool private entered;

    event SwapExecuted(uint256 indexed orderNonce, bool aToB, uint256 amountIn, uint256 amountOut);
    event PauseChanged(bool paused);
    event VaultRetired(uint256 nextNonce);
    event Recovered(uint256 amountA, uint256 amountB);

    constructor(
        address admin,
        address trader,
        address destination,
        address stopper,
        IToken a,
        IToken b,
        IRouter venue,
        uint256 aLimit,
        uint256 bLimit
    ) {
        if (
            stopper == address(0) || stopper == trader || admin == address(0) || trader == address(0)
                || destination == address(0) || admin == trader || destination == trader || destination == address(this)
                || address(a) == address(0) || address(b) == address(0) || a == b || address(venue) == address(0)
                || aLimit == 0 || bLimit == 0
        ) revert InvalidOrder();
        operator = admin;
        executor = trader;
        treasury = destination;
        guardian = stopper;
        tokenA = a;
        tokenB = b;
        router = venue;
        capA = aLimit;
        capB = bLimit;
    }

    modifier onlyOperator() {
        if (msg.sender != operator) revert Unauthorized();
        _;
    }

    modifier locked() {
        if (entered) revert Busy();
        entered = true;
        _;
        entered = false;
    }

    function associateTokens() external onlyOperator locked {
        _associate(address(tokenA));
        _associate(address(tokenB));
    }

    function _associate(address token) private {
        int64 status = IAssociation(token).associate();
        // Hedera ResponseCodeEnum: SUCCESS and TOKEN_ALREADY_ASSOCIATED_TO_ACCOUNT.
        if (status != 22 && status != 194) revert TokenFailure();
    }

    function executeSwap(bool aToB, uint256 amount, uint256 minOut, uint256 deadline, uint256 expectedNonce)
        external
        locked
        returns (uint256 received)
    {
        if (msg.sender != executor) revert Unauthorized();
        if (retired || paused) revert Inactive();
        if (
            expectedNonce != nonce || amount == 0 || minOut == 0 || amount > (aToB ? capA : capB)
                || deadline < block.timestamp || deadline > block.timestamp + 120
        ) revert InvalidOrder();
        IToken input = aToB ? tokenA : tokenB;
        IToken output = aToB ? tokenB : tokenA;
        uint256 beforeIn = input.balanceOf(address(this));
        uint256 beforeOut = output.balanceOf(address(this));
        address[] memory path = new address[](2);
        path[0] = address(input);
        path[1] = address(output);
        uint256 quoted = router.getAmountsOut(amount, path)[1];
        // A relative floor bound to this venue; this is not an independent price oracle.
        if (minOut < quoted - quoted / 100) revert InvalidOrder();
        nonce++;
        if (!input.approve(address(router), amount)) revert TokenFailure();
        router.swapExactTokensForTokens(amount, minOut, path, address(this), deadline);
        if (!input.approve(address(router), 0)) revert TokenFailure();
        received = output.balanceOf(address(this)) - beforeOut;
        if (received < minOut || beforeIn - input.balanceOf(address(this)) != amount) revert InvalidOrder();
        emit SwapExecuted(expectedNonce, aToB, amount, received);
    }

    function setPaused(bool value) external onlyOperator {
        if (retired) revert Inactive();
        paused = value;
        emit PauseChanged(value);
    }

    function retire() external {
        if (msg.sender != operator && msg.sender != guardian) revert Unauthorized();
        if (retired) revert Inactive();
        retired = true;
        emit VaultRetired(nonce);
    }

    function recover() external onlyOperator locked {
        if (!paused && !retired) revert InvalidOrder();
        uint256 a = tokenA.balanceOf(address(this));
        uint256 b = tokenB.balanceOf(address(this));
        if (a != 0 && !tokenA.transfer(treasury, a)) revert TokenFailure();
        if (b != 0 && !tokenB.transfer(treasury, b)) revert TokenFailure();
        emit Recovered(a, b);
    }
}
